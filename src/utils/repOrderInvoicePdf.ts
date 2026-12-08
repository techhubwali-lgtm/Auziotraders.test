import { jsPDF } from 'jspdf';
import {
  formatRepMoney,
  getOrderNativePricing,
} from '../services/enterpriseService';
import type { CompanySettings, ExportOrder } from '../types/portal';

/**
 * Generates and downloads a clean, customer-ready PDF invoice for a Sales Rep order.
 * Strictly omits any internal buying cost, vendor fee, or company profit margin.
 */
export function downloadRepOrderInvoicePdf(params: {
  order: ExportOrder;
  settings: CompanySettings;
  fxRates?: Record<string, number>;
}): void {
  const { order, settings, fxRates } = params;
  const pricing = getOrderNativePricing(order, fxRates);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;

  // Format currency safely for standard PDF Helvetica font
  const fmtPdfMoney = (amount: number): string => {
    const formatted = formatRepMoney(amount, pricing.currency);
    // Built-in Helvetica supports £, $, ¥, Rs cleanly; ensure Euro renders crisply as EUR if needed
    return formatted.replace('€', 'EUR ');
  };

  // Top Navy Brand Header Band
  doc.setFillColor(11, 20, 38); // #0B1426
  doc.rect(0, 0, pageWidth, 34, 'F');
  // Crimson Accent Stripe
  doc.setFillColor(200, 16, 46); // #C8102E
  doc.rect(0, 34, pageWidth, 2, 'F');

  // Company Title & Contact
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text((settings.companyName || 'AUZIO TRADERS').toUpperCase(), margin, 15);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(settings.tagline || 'Japanese Vehicle Export & Global Logistics', margin, 21);
  const contactLine = [
    settings.officeAddress || 'Yokohama, Japan',
    settings.supportEmail || 'sales@auziotraders.com',
    settings.whatsappPhone || settings.companyPhone || '',
  ]
    .filter(Boolean)
    .join('  |  ');
  doc.text(contactLine.slice(0, 105), margin, 27);

  // Invoice Label Right Side
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('INVOICE', pageWidth - margin, 15, { align: 'right' });

  const invoiceNo = `INV-${order.orderNumber}`;
  const issueDate = new Date().toISOString().slice(0, 10);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(226, 232, 240);
  doc.text(`Invoice No: ${invoiceNo}`, pageWidth - margin, 22, { align: 'right' });
  doc.text(`Date: ${issueDate}`, pageWidth - margin, 27, { align: 'right' });

  let y = 46;

  // Two-column info block: Bill To & Order Details
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, y, contentWidth, 30, 2, 2, 'FD');

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('BILL TO', margin + 5, y + 7);
  doc.text('ORDER DETAILS', margin + contentWidth / 2 + 5, y + 7);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(order.customerName || 'Customer', margin + 5, y + 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  const billSub =
    order.customerCompany && order.customerCompany !== order.customerName
      ? order.customerCompany
      : order.buyerType === 'dealer'
        ? 'Dealer Account'
        : 'Retail Buyer';
  doc.text(billSub, margin + 5, y + 19);
  doc.text(
    `Destination Port: ${order.destinationPortName || 'To be confirmed'}`,
    margin + 5,
    y + 25
  );

  // Right column details
  const rightX = margin + contentWidth / 2 + 5;
  doc.text(`Order Ref: ${order.orderNumber}`, rightX, y + 13);
  doc.text(`Currency: ${pricing.currency}`, rightX, y + 19);
  doc.text(
    `Payment Due: ${order.paymentDueDate || 'Before vessel arrival'}`,
    rightX,
    y + 25
  );

  y += 38;

  // Vehicle & Shipping Summary Section
  doc.setTextColor(11, 20, 38);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Vehicle & Export Summary', margin, y);
  y += 4;

  // Table header
  doc.setFillColor(11, 20, 38);
  doc.rect(margin, y, contentWidth, 8, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('Description', margin + 4, y + 5.5);
  doc.text('Chassis No.', margin + 92, y + 5.5);
  doc.text('C&F Price', pageWidth - margin - 4, y + 5.5, { align: 'right' });

  y += 8;

  // Vehicle row
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(255, 255, 255);
  doc.rect(margin, y, contentWidth, 18, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(order.vehicleTitle || 'Export Vehicle', margin + 4, y + 7);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  const specBits = [
    order.vehicleColour ? `Colour: ${order.vehicleColour}` : '',
    order.vehicleMileageKm ? `Mileage: ${order.vehicleMileageKm.toLocaleString()} km` : '',
    order.loadingPort
      ? `Route: ${order.loadingPort} -> ${order.destinationPortName || 'TBD'}`
      : `Port: ${order.destinationPortName || 'TBD'}`,
  ]
    .filter(Boolean)
    .join('  |  ');
  doc.text(specBits.slice(0, 72), margin + 4, y + 13.5);

  doc.setFont('courier', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(order.chassisCode || order.vehicleStockCode || 'N/A', margin + 92, y + 9);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(fmtPdfMoney(pricing.cnf), pageWidth - margin - 4, y + 9, { align: 'right' });

  y += 24;

  // Shipping details strip if available
  if (order.vesselName || order.blNumber || order.etdDate || order.etaDate) {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, y, contentWidth, 14, 2, 2, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    const shipText = [
      order.vesselName ? `Vessel: ${order.vesselName}` : '',
      order.blNumber ? `B/L No: ${order.blNumber}` : '',
      order.etdDate ? `Left Japan: ${order.etdDate}` : '',
      order.etaDate ? `Est. Arrival: ${order.etaDate}` : '',
    ]
      .filter(Boolean)
      .join('    |    ');
    doc.text(shipText.slice(0, 110), margin + 4, y + 8.5);
    y += 20;
  }

  // Payments Received Section
  doc.setTextColor(11, 20, 38);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Payments Received', margin, y);
  y += 4;

  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(226, 232, 240);
  doc.rect(margin, y, contentWidth, 8, 'FD');
  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('Date', margin + 4, y + 5.5);
  doc.text('Method', margin + 36, y + 5.5);
  doc.text('Reference', margin + 78, y + 5.5);
  doc.text('Amount', pageWidth - margin - 4, y + 5.5, { align: 'right' });
  y += 8;

  const payments = Array.isArray(order.repPayments) ? order.repPayments : [];
  if (payments.length === 0) {
    doc.setFillColor(255, 255, 255);
    doc.rect(margin, y, contentWidth, 10, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    const emptyMsg =
      pricing.paid > 0
        ? `Recorded payments totalling ${fmtPdfMoney(pricing.paid)}`
        : 'No payments recorded yet.';
    doc.text(emptyMsg, margin + 4, y + 6.5);
    y += 10;
  } else {
    for (const p of payments) {
      if (y > 240) {
        doc.addPage();
        y = 20;
      }
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(226, 232, 240);
      doc.rect(margin, y, contentWidth, 9, 'FD');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(15, 23, 42);
      doc.text(p.date || '-', margin + 4, y + 6);
      doc.text(p.method || 'Bank transfer', margin + 36, y + 6);
      doc.text((p.reference || '-').slice(0, 34), margin + 78, y + 6);
      doc.setFont('helvetica', 'bold');
      doc.text(fmtPdfMoney(p.amount), pageWidth - margin - 4, y + 6, { align: 'right' });
      y += 9;
    }
  }

  y += 10;

  // Totals Summary Box (Right-Aligned)
  const boxW = 84;
  const boxX = pageWidth - margin - boxW;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(boxX, y, boxW, 30, 2, 2, 'FD');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Total C&F Price', boxX + 5, y + 8);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.text(fmtPdfMoney(pricing.cnf), boxX + boxW - 5, y + 8, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text('Total Paid', boxX + 5, y + 15);
  doc.setTextColor(21, 128, 61);
  doc.setFont('helvetica', 'bold');
  doc.text(fmtPdfMoney(pricing.paid), boxX + boxW - 5, y + 15, { align: 'right' });

  doc.setDrawColor(203, 213, 225);
  doc.line(boxX + 4, y + 19, boxX + boxW - 4, y + 19);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(11, 20, 38);
  doc.text('Balance Due', boxX + 5, y + 26);

  if (pricing.balance > 0) {
    doc.setTextColor(200, 16, 46);
    doc.text(fmtPdfMoney(pricing.balance), boxX + boxW - 5, y + 26, { align: 'right' });
  } else {
    doc.setTextColor(21, 128, 61);
    doc.text('PAID IN FULL', boxX + boxW - 5, y + 26, { align: 'right' });
  }

  // Bank Details Note (Left Side next to Totals)
  if (settings.bankName || settings.accountName) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(11, 20, 38);
    doc.text('Payment Instructions', margin, y + 6);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    const bankLines = [
      settings.bankName ? `Bank: ${settings.bankName}` : '',
      settings.accountName ? `Account Name: ${settings.accountName}` : '',
      settings.accountNumber ? `Account / IBAN: ${settings.iban || settings.accountNumber}` : '',
      settings.swiftCode ? `SWIFT / BIC: ${settings.swiftCode}` : '',
      `Reference: ${order.orderNumber}`,
    ].filter(Boolean);
    bankLines.forEach((line, idx) => {
      doc.text(line.slice(0, 56), margin, y + 12 + idx * 4.5);
    });
  }

  // Footer
  const footerY = doc.internal.pageSize.getHeight() - 14;
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, footerY - 5, pageWidth - margin, footerY - 5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Thank you for your business with ${settings.companyName || 'Auzio Traders'}. Please include Order ${order.orderNumber} on your transfer reference.`,
    pageWidth / 2,
    footerY,
    { align: 'center' }
  );

  const safeOrderNo = (order.orderNumber || 'Order').replace(/[^a-zA-Z0-9_-]/g, '');
  doc.save(`${safeOrderNo}-Invoice.pdf`);
}
