/**
 * Compresses an uploaded image File into a bounded JPEG data URI
 * safe for fast loading and Firestore document size limits (< 150 KB).
 */
export async function compressVehicleImage(
  file: File,
  maxWidth = 960,
  quality = 0.78
): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    return await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('Image processing timed out. Please use a JPG or PNG photo.'));
      }, 6000);

      const img = new Image();
      img.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Unsupported or corrupted image file.'));
      };
      img.onload = () => {
        clearTimeout(timer);
        const naturalW = Math.max(1, img.naturalWidth || img.width || 1);
        const naturalH = Math.max(1, img.naturalHeight || img.height || 1);

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable.'));
          return;
        }

        const attempts: Array<[number, number]> = [
          [maxWidth, quality],
          [Math.min(maxWidth, 800), 0.65],
          [680, 0.55],
          [560, 0.48],
        ];

        let dataUrl = '';
        for (const [targetMaxW, q] of attempts) {
          const scale = naturalW > targetMaxW ? targetMaxW / naturalW : 1;
          const targetWidth = Math.max(1, Math.round(naturalW * scale));
          const targetHeight = Math.max(1, Math.round(naturalH * scale));
          canvas.width = targetWidth;
          canvas.height = targetHeight;
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, targetWidth, targetHeight);
          ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
          dataUrl = canvas.toDataURL('image/jpeg', q);
          if (dataUrl.length <= 165_000) {
            break;
          }
        }

        if (dataUrl.length > 195_000) {
          reject(new Error('Image is still too large after compression. Please use a smaller photo.'));
          return;
        }
        resolve(dataUrl);
      };
      img.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
