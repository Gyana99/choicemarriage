/**
 * Shared canvas captcha used by login, forgot-password and reset-password.
 *
 * NOTE: this preserves the site's existing behaviour — the code is generated
 * and checked in the browser only. The backend does not verify it, so it is a
 * light deterrent, not real bot protection (see revamp report).
 */
export function randomCaptchaCode(length = 6): string {
  let result = '';
  for (let i = 0; i < length; i++) result += Math.floor(Math.random() * 10).toString();
  return result;
}

/** Draws the code on a soft-grey canvas (brand rose + focus blue, never black). */
export function drawCaptcha(code: string): string {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  canvas.width = 180;
  canvas.height = 52;
  ctx.fillStyle = '#f1f1f1';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < 4; i++) {
    ctx.strokeStyle = i % 2 ? '#d0d0d0' : '#e2c3c8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(Math.random() * 40, Math.random() * 52);
    ctx.lineTo(140 + Math.random() * 40, Math.random() * 52);
    ctx.stroke();
  }
  ctx.font = 'bold 26px "DM Sans", Arial, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  const step = canvas.width / (code.length + 1);
  code.split('').forEach((ch, i) => {
    ctx.save();
    ctx.translate(step * (i + 1), 27 + (Math.random() * 6 - 3));
    ctx.rotate((Math.random() - 0.5) * 0.35);
    ctx.fillStyle = i % 2 ? '#405f9c' : '#a91e34';
    ctx.fillText(ch, 0, 0);
    ctx.restore();
  });
  return canvas.toDataURL();
}
