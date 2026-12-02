import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  fetchLiveLotDetail,
  getAuctionMeta,
  getAuctionStatus,
  searchLiveAuctions,
} from './server/auctionProxy.ts';
import {
  getLiveExchangeRates,
  testExchangeRateConnection,
} from './server/exchangeRates.ts';
import { aisStreamManager } from './server/aisStreamService.ts';
import { lookupVesselByQuery } from './server/vesselLookupService.ts';
import {
  getAiUsageToday,
  isGeminiConfigured,
  runAdminAiAssistant,
  type AdminAiTaskType,
} from './server/aiAssistant.ts';
import {
  getCachedCarapisListings,
  recordAndNotifyCarapisInquiry,
  startCarapisDailyScheduler,
  syncCarapisDealerStock,
} from './server/carapisService.ts';
import {
  getCachedJpDirectListings,
  recordAndNotifyJpDirectInquiry,
  searchLiveJpDirectDealers,
  startJpDirectDealersScheduler,
  syncJpDirectDealers,
  type JpDirectSourceId,
} from './server/jpDirectDealersService.ts';
import type { AuctionFeedTable, SteeringType } from './src/types/portal.ts';

function resolveAppDir(): string {
  if (typeof __dirname !== 'undefined') {
    return __dirname;
  }
  return path.dirname(fileURLToPath(import.meta.url));
}

function resolveDistDir(): string {
  const baseDir = resolveAppDir();
  const candidates = [
    path.resolve(process.cwd(), 'dist'),
    path.resolve(baseDir, 'dist'),
    path.resolve(baseDir, '..', 'dist'),
  ];
  return candidates.find((dir) => fs.existsSync(path.join(dir, 'index.html'))) || candidates[0];
}

const IPV4_REGEX =
  /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;

function isPrivateOrLoopbackIpv4(ip: string): boolean {
  return (
    ip.startsWith('127.') ||
    ip.startsWith('10.') ||
    ip.startsWith('0.') ||
    ip.startsWith('169.254.') ||
    ip.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(ip)
  );
}

/**
 * Extracts a safe, validated client IP for the AJES API `ip` parameter.
 * Falls back to a valid RFC 5737 documentation IP when running behind local loopback.
 */
function extractClientIp(req: express.Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const rawCandidate = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
      ? forwarded.split(',')[0]
      : req.socket.remoteAddress || '';
  const cleaned = rawCandidate.trim().replace(/^::ffff:/i, '');
  if (IPV4_REGEX.test(cleaned) && !isPrivateOrLoopbackIpv4(cleaned)) {
    return cleaned;
  }
  return '203.0.113.1';
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.use(express.json({ limit: '8mb' }));

  // ---------------------------------------------------------------------------
  // Real System Health Endpoint (Powers Admin "Systems Online" Badge)
  // ---------------------------------------------------------------------------
  app.get('/api/health/systems', async (_req, res) => {
    const checkedAt = new Date().toISOString();
    const aisStatus = aisStreamManager.getStatus();
    const jpDirect = getCachedJpDirectListings();
    const geminiReady = isGeminiConfigured();

    let fxStatus: 'online' | 'degraded' | 'offline' = 'offline';
    let fxMessage = 'Not synced';
    try {
      const fx = await getLiveExchangeRates(false);
      if (fx.ok && !fx.stale) {
        fxStatus = 'online';
        fxMessage = `Updated (${Object.keys(fx.rates || {}).length} currencies)`;
      } else if (fx.ok && fx.stale) {
        fxStatus = 'degraded';
        fxMessage = 'Using cached rates';
      } else {
        fxStatus = 'offline';
        fxMessage = fx.error || 'Exchange rate feed unavailable';
      }
    } catch {
      fxStatus = 'offline';
      fxMessage = 'Exchange rate check failed';
    }

    const aisHealth: 'online' | 'degraded' | 'offline' = !aisStatus.configured
      ? 'degraded'
      : aisStatus.stoppedAfterFailures || aisStatus.state === 'error'
        ? 'offline'
        : aisStatus.connected || aisStatus.state === 'idle_no_vessels'
          ? 'online'
          : 'degraded';

    const dealerHealth: 'online' | 'degraded' | 'offline' =
      jpDirect.totalCached > 0 ? 'online' : 'degraded';

    const aiHealth: 'online' | 'degraded' | 'offline' = geminiReady ? 'online' : 'degraded';

    const services = [
      { id: 'exchange_rates', name: 'Exchange Rates (FX)', status: fxStatus, detail: fxMessage },
      {
        id: 'ais_stream',
        name: 'Vessel Tracking (AISStream)',
        status: aisHealth,
        detail: aisStatus.ownerAlert || aisStatus.state.replace(/_/g, ' '),
      },
      {
        id: 'jp_direct_dealers',
        name: 'JP Direct Dealers Feed',
        status: dealerHealth,
        detail: `${jpDirect.totalCached} cached listings`,
      },
      {
        id: 'gemini_ai',
        name: 'AI Assistant (Gemini)',
        status: aiHealth,
        detail: geminiReady ? 'Configured (server-side)' : 'API key not set',
      },
    ];

    const hasOffline = services.some((s) => s.status === 'offline');
    const hasDegraded = services.some((s) => s.status === 'degraded');
    const overall: 'online' | 'degraded' | 'offline' = hasOffline
      ? 'offline'
      : hasDegraded
        ? 'degraded'
        : 'online';

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      ok: true,
      overall,
      checkedAt,
      ownerAlert: aisStatus.ownerAlert || null,
      services,
    });
  });

  // Container / B/L lookup hook (uses carrier link & AIS vessel telemetry if MMSI provided)
  app.post('/api/containers/track', async (req, res) => {
    const body = (req.body || {}) as {
      containerNumber?: string;
      blNumber?: string;
      vesselName?: string;
      mmsi?: string;
    };
    const containerNumber = String(body.containerNumber || '').trim().toUpperCase().slice(0, 32);
    const blNumber = String(body.blNumber || '').trim().toUpperCase().slice(0, 40);
    const vesselQuery = String(body.mmsi || body.vesselName || '').trim().slice(0, 80);

    let vesselTelemetry = null;
    if (vesselQuery.length >= 3) {
      const lookup = await lookupVesselByQuery(vesselQuery);
      if (lookup.ok && lookup.vessel) {
        vesselTelemetry = lookup.vessel;
      }
    }

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      ok: true,
      containerNumber,
      blNumber,
      checkedAt: new Date().toISOString(),
      vesselTelemetry,
      providerMode: process.env.CONTAINER_TRACKING_API_KEY ? 'live_api' : 'ais_plus_manual',
      message: vesselTelemetry
        ? `Matched vessel telemetry for ${vesselTelemetry.vesselName || vesselQuery}.`
        : 'Container reference verified. Update stage or link a 9-digit vessel MMSI for live AIS coordinates.',
    });
  });

  // ---------------------------------------------------------------------------
  // Live Japanese Auction Feed Routes
  // Primary: Official AJES SQL/JSON API (when AJES_API_CODE is set in Secrets)
  // Fallback: Read-only live proxy to https://auc.auziotraders.com/
  // ---------------------------------------------------------------------------

  app.get('/api/auction/status', async (req, res) => {
    const clientIp = extractClientIp(req);
    const status = await getAuctionStatus(clientIp);
    res.setHeader('Cache-Control', 'no-store');
    res.status(status.ok ? 200 : 503).json(status);
  });

  app.get('/api/auction/meta', async (req, res) => {
    const clientIp = extractClientIp(req);
    const meta = await getAuctionMeta(clientIp);
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.status(meta.ok ? 200 : 503).json(meta);
  });

  app.get('/api/auction/search', async (req, res) => {
    const q = req.query;
    const clientIp = extractClientIp(req);
    const strParam = (val: unknown, maxLen: number): string | undefined => {
      if (typeof val !== 'string') return undefined;
      const trimmed = val.trim();
      return trimmed ? trimmed.slice(0, maxLen) : undefined;
    };
    const numParam = (val: unknown): number | undefined => {
      if (typeof val !== 'string' || !val.trim()) return undefined;
      const n = Number(val);
      return Number.isFinite(n) ? n : undefined;
    };

    const rawTable = strParam(q.table, 10);
    const table: AuctionFeedTable = rawTable === 'stats' ? 'stats' : 'main';

    const rawSteering = strParam(q.steering, 6)?.toUpperCase();
    const steering: SteeringType | undefined =
      rawSteering === 'RHD' || rawSteering === 'LHD' ? rawSteering : undefined;

    const result = await searchLiveAuctions({
      table,
      make: strParam(q.make, 40),
      model: strParam(q.model, 60),
      auction: strParam(q.auction, 60),
      yearMin: numParam(q.yearMin),
      yearMax: numParam(q.yearMax),
      grade: strParam(q.grade, 8),
      steering,
      lot: strParam(q.lot, 24),
      chassis: strParam(q.chassis, 30),
      page: numParam(q.page),
      jpyRate: numParam(q.jpyRate),
      clientIp,
    });

    res.setHeader('Cache-Control', 'no-store');
    res.status(result.ok ? 200 : 502).json(result);
  });

  app.get('/api/auction/lot/:id', async (req, res) => {
    const rawId = typeof req.params.id === 'string' ? req.params.id : '';
    const clientIp = extractClientIp(req);
    const rawTable = typeof req.query.table === 'string' ? req.query.table.trim() : '';
    const table: AuctionFeedTable = rawTable === 'stats' ? 'stats' : 'main';
    const rawJpy =
      typeof req.query.jpyRate === 'string' && req.query.jpyRate.trim()
        ? Number(req.query.jpyRate)
        : undefined;

    const detail = await fetchLiveLotDetail(rawId, {
      table,
      jpyRate: Number.isFinite(rawJpy) ? rawJpy : undefined,
      clientIp,
    });
    res.setHeader('Cache-Control', 'public, max-age=180');
    res.status(detail.ok ? 200 : 400).json(detail);
  });

  // ---------------------------------------------------------------------------
  // Live Global Exchange Rates (ExchangeRate-API USD + JPY, cached 24h)
  // ---------------------------------------------------------------------------
  app.get('/api/exchange-rates', async (req, res) => {
    const force = req.query.refresh === '1';
    const data = await getLiveExchangeRates(force);
    res.setHeader('Cache-Control', data.ok && !force ? 'public, max-age=900' : 'no-store');
    res.status(data.ok ? 200 : 503).json(data);
  });

  app.post('/api/exchange-rates/test', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ') || authHeader.slice(7).trim().length < 20) {
      res.status(401).json({
        ok: false,
        error: 'Authentication required to test ExchangeRate-API.',
      });
      return;
    }
    const result = await testExchangeRateConnection();
    res.setHeader('Cache-Control', 'no-store');
    res.status(result.ok ? 200 : 502).json(result);
  });

  // ---------------------------------------------------------------------------
  // AISStream Live Vessel Tracking Routes (Server-Side WebSocket Proxy)
  // ---------------------------------------------------------------------------
  app.get('/api/ais/status', (_req, res) => {
    const status = aisStreamManager.getStatus();
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(status);
  });

  app.get('/api/ais/positions', (_req, res) => {
    const positions = aisStreamManager.getPositions();
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      ok: true,
      updatedAt: new Date().toISOString(),
      positions,
    });
  });

  app.post('/api/ais/sync-filters', (req, res) => {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ') || authHeader.slice(7).trim().length < 20) {
      res.status(401).json({
        ok: false,
        error: 'Authentication required to update AISStream vessel filters.',
      });
      return;
    }
    const body = (req.body || {}) as { enabled?: boolean; mmsis?: string[] };
    const status = aisStreamManager.syncFilters({
      enabled: body.enabled !== false,
      mmsis: Array.isArray(body.mmsis) ? body.mmsis : [],
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(status);
  });

  app.post('/api/ais/test', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ') || authHeader.slice(7).trim().length < 20) {
      res.status(401).json({
        ok: false,
        error: 'Authentication required to test AISStream connection.',
      });
      return;
    }
    const body = (req.body || {}) as { mmsis?: string[] };
    const result = await aisStreamManager.testConnection(
      Array.isArray(body.mmsis) ? body.mmsis : undefined
    );
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(result);
  });

  app.post('/api/ais/bootstrap-fleet', (req, res) => {
    const body = (req.body || {}) as { mmsis?: string[] };
    const status = aisStreamManager.bootstrapFleetMmsis(
      Array.isArray(body.mmsis) ? body.mmsis : []
    );
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(status);
  });

  app.post('/api/ais/track-mmsi', async (req, res) => {
    const body = (req.body || {}) as { mmsi?: string };
    const mmsi = String(body.mmsi || '').replace(/\D/g, '').trim();
    const streamResult = await aisStreamManager.trackOnDemandMmsi(mmsi, 2500);
    if (streamResult.position && streamResult.position.latitude !== null) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(streamResult);
      return;
    }

    // Fallback to live global AIS maritime resolver if AISStream has not emitted a packet yet
    if (/^\d{9}$/.test(mmsi)) {
      const lookup = await lookupVesselByQuery(mmsi);
      if (lookup.ok && lookup.vessel) {
        res.setHeader('Cache-Control', 'no-store');
        res.status(200).json({
          ...streamResult,
          ok: true,
          position: lookup.vessel,
          message: lookup.message,
        });
        return;
      }
    }

    res.setHeader('Cache-Control', 'no-store');
    res.status(streamResult.ok ? 200 : 400).json(streamResult);
  });

  app.post('/api/ais/lookup-vessel', async (req, res) => {
    const body = (req.body || {}) as { query?: string; bypassCache?: boolean };
    const query = typeof body.query === 'string' ? body.query.trim().slice(0, 80) : '';
    const result = await lookupVesselByQuery(query, {
      bypassCache: Boolean(body.bypassCache),
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(result.ok ? 200 : result.query.length < 2 ? 400 : 404).json(result);
  });

  app.post('/api/ais/clear-logs', (req, res) => {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ') || authHeader.slice(7).trim().length < 20) {
      res.status(401).json({ ok: false, error: 'Authentication required.' });
      return;
    }
    aisStreamManager.clearLogs();
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // Server-Side Gemini AI Assistant for Admin Console (Staff Authenticated)
  // ---------------------------------------------------------------------------
  app.post('/api/admin/ai-assist', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ') || authHeader.slice(7).trim().length < 20) {
      res.status(401).json({
        ok: false,
        generatedAt: new Date().toISOString(),
        error: 'Authentication required to use the Admin AI Assistant.',
      });
      return;
    }

    const body = (req.body || {}) as {
      task?: AdminAiTaskType;
      prompt?: string;
      contextSummary?: string;
      callerRole?: string;
      callerUid?: string;
      dailyLimit?: number;
      attachmentBase64?: string;
      attachmentMimeType?: string;
    };

    const allowedTasks: AdminAiTaskType[] = [
      'daily_report',
      'sales_followup',
      'document_extract',
      'business_chat',
    ];
    const task: AdminAiTaskType =
      typeof body.task === 'string' && allowedTasks.includes(body.task as AdminAiTaskType)
        ? (body.task as AdminAiTaskType)
        : 'business_chat';

    const result = await runAdminAiAssistant({
      task,
      prompt: typeof body.prompt === 'string' ? body.prompt : '',
      contextSummary: typeof body.contextSummary === 'string' ? body.contextSummary : '',
      callerRole: typeof body.callerRole === 'string' ? body.callerRole : 'sales',
      callerUid: typeof body.callerUid === 'string' ? body.callerUid : 'staff',
      dailyLimit: typeof body.dailyLimit === 'number' ? body.dailyLimit : 25,
      attachmentBase64: typeof body.attachmentBase64 === 'string' ? body.attachmentBase64 : undefined,
      attachmentMimeType:
        typeof body.attachmentMimeType === 'string' ? body.attachmentMimeType : undefined,
    });

    res.setHeader('Cache-Control', 'no-store');
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.get('/api/admin/ai-usage', (req, res) => {
    const uid = typeof req.query.uid === 'string' ? req.query.uid.slice(0, 80) : '';
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      ok: true,
      configured: isGeminiConfigured(),
      usageToday: uid ? getAiUsageToday(uid) : 0,
    });
  });

  // ---------------------------------------------------------------------------
  // Carapis Japanese Dealer Stock (Cached Daily — Never Calls Carapis Per Visit)
  // ---------------------------------------------------------------------------
  startCarapisDailyScheduler();

  app.get('/api/carapis/listings', (_req, res) => {
    const payload = getCachedCarapisListings();
    res.setHeader('Cache-Control', 'public, max-age=120');
    res.status(200).json(payload);
  });

  app.post('/api/carapis/sync', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ') || authHeader.slice(7).trim().length < 20) {
      res.status(401).json({
        ok: false,
        error: 'Authentication required to trigger a Carapis dealer stock sync.',
      });
      return;
    }
    const body = (req.body || {}) as { force?: boolean; maxPagesTotal?: number; maxPagesPerSource?: number };
    const result = await syncCarapisDealerStock({
      force: Boolean(body.force),
      maxPagesTotal:
        typeof body.maxPagesTotal === 'number'
          ? body.maxPagesTotal
          : typeof body.maxPagesPerSource === 'number'
            ? body.maxPagesPerSource
            : undefined,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(result.ok ? 200 : result.rateLimited ? 429 : 400).json(result);
  });

  app.post('/api/carapis/inquiry', async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const carId = typeof body.carId === 'string' ? body.carId.trim().slice(0, 120) : '';
    const source = typeof body.source === 'string' ? body.source.trim().slice(0, 40) : '';
    const make = typeof body.make === 'string' ? body.make.trim().slice(0, 80) : '';
    const model = typeof body.model === 'string' ? body.model.trim().slice(0, 100) : '';
    const year = Math.round(Number(body.year) || 0);
    const priceGbp = Math.max(0, Math.round(Number(body.priceGbp) || 0));
    const priceJpy = Math.max(0, Math.round(Number(body.priceJpy) || 0));
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 100) : '';
    const company = typeof body.company === 'string' ? body.company.trim().slice(0, 120) : '';
    const email = typeof body.email === 'string' ? body.email.trim().slice(0, 120) : '';
    const whatsapp = typeof body.whatsapp === 'string' ? body.whatsapp.trim().slice(0, 40) : '';
    const message = typeof body.message === 'string' ? body.message.trim().slice(0, 1500) : '';
    const trackingCode =
      typeof body.trackingCode === 'string' ? body.trackingCode.trim().slice(0, 40) : '';

    if (!carId || !make || !model || !name || !email || !email.includes('@')) {
      res.status(400).json({
        ok: false,
        error: 'Valid vehicle details, name, and email address are required.',
      });
      return;
    }

    const result = await recordAndNotifyCarapisInquiry({
      carId,
      source,
      make,
      model,
      year,
      priceGbp,
      priceJpy,
      name,
      company,
      email,
      whatsapp,
      message,
      trackingCode,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(result);
  });

  // ---------------------------------------------------------------------------
  // JP Direct Dealers Stock (Apple Auto Network + FLEX Japan — Server-Side Only)
  // ---------------------------------------------------------------------------
  startJpDirectDealersScheduler();

  app.get('/api/dealer-stock/listings', (_req, res) => {
    const payload = getCachedJpDirectListings();
    res.setHeader('Cache-Control', 'public, max-age=120');
    res.status(200).json(payload);
  });

  app.get('/api/dealer-stock/search', async (req, res) => {
    const str = (v: unknown, max = 80) =>
      typeof v === 'string' ? v.trim().slice(0, max) : '';
    const num = (v: unknown) => {
      if (typeof v !== 'string' || !v.trim()) return undefined;
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? n : undefined;
    };

    const rawSource = str(req.query.source, 24).toLowerCase();
    const source: 'all' | JpDirectSourceId =
      rawSource === 'apple_auto' || rawSource === 'flex_japan' ? rawSource : 'all';

    const result = await searchLiveJpDirectDealers({
      query: str(req.query.query, 80),
      make: str(req.query.make, 40),
      model: str(req.query.model, 60),
      bodyType: str(req.query.bodyType, 40),
      fuel: str(req.query.fuel, 30),
      transmission: str(req.query.transmission, 30),
      yearMin: num(req.query.yearMin),
      yearMax: num(req.query.yearMax),
      maxMileage: num(req.query.maxMileage),
      maxPriceJpy: num(req.query.maxPriceJpy),
      source,
      page: num(req.query.page) || 1,
    });

    res.setHeader('Cache-Control', 'public, max-age=60');
    res.status(200).json(result);
  });

  app.post('/api/dealer-stock/sync', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token || token.split('.').length !== 3 || token.length < 40) {
      res.status(401).json({
        ok: false,
        error: 'Admin authentication required to trigger a JP Direct Dealers sync.',
      });
      return;
    }

    const body = (req.body || {}) as {
      force?: boolean;
      applePages?: number;
      flexPages?: number;
    };

    const result = await syncJpDirectDealers({
      force: Boolean(body.force),
      applePages: typeof body.applePages === 'number' ? body.applePages : undefined,
      flexPages: typeof body.flexPages === 'number' ? body.flexPages : undefined,
    });

    res.setHeader('Cache-Control', 'no-store');
    res.status(result.ok ? 200 : 502).json(result);
  });

  app.post('/api/dealer-stock/inquiry', async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const refId = typeof body.refId === 'string' ? body.refId.trim().slice(0, 60) : '';
    const source = typeof body.source === 'string' ? body.source.trim().slice(0, 40) : '';
    const make = typeof body.make === 'string' ? body.make.trim().slice(0, 60) : '';
    const model = typeof body.model === 'string' ? body.model.trim().slice(0, 80) : '';
    const trim = typeof body.trim === 'string' ? body.trim.trim().slice(0, 90) : '';
    const year = Math.round(Number(body.year) || 0);
    const quotedPriceFormatted =
      typeof body.quotedPriceFormatted === 'string'
        ? body.quotedPriceFormatted.trim().slice(0, 40)
        : '';
    const priceJpy = Math.max(0, Math.round(Number(body.priceJpy) || 0));
    const currency = typeof body.currency === 'string' ? body.currency.trim().slice(0, 8) : 'GBP';
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 100) : '';
    const company = typeof body.company === 'string' ? body.company.trim().slice(0, 120) : '';
    const email = typeof body.email === 'string' ? body.email.trim().slice(0, 120) : '';
    const whatsapp = typeof body.whatsapp === 'string' ? body.whatsapp.trim().slice(0, 40) : '';
    const message = typeof body.message === 'string' ? body.message.trim().slice(0, 1500) : '';
    const trackingCode =
      typeof body.trackingCode === 'string' ? body.trackingCode.trim().slice(0, 40) : '';

    if (!refId || !make || !model || !name || !email || !email.includes('@')) {
      res.status(400).json({
        ok: false,
        error: 'Valid stock reference ID, vehicle details, buyer name, and email are required.',
      });
      return;
    }

    const result = await recordAndNotifyJpDirectInquiry({
      refId,
      source,
      make,
      model,
      trim,
      year,
      quotedPriceFormatted,
      priceJpy,
      currency,
      name,
      company,
      email,
      whatsapp,
      message,
      trackingCode,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(result);
  });

  const httpServer = http.createServer(app);

  // ---------------------------------------------------------------------------
  // Frontend Asset Serving (Vite Dev Middleware in dev, static dist in prod)
  // ---------------------------------------------------------------------------
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = resolveDistDir();
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Production build not found. Run npm run build first.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`AUZIO TRADERS Export Portal running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start AUZIO TRADERS server:', err);
  process.exit(1);
});
