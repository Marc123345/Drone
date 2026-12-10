/** Hero background photo (carbon fibre / brushed metal), served and resized by ImageKit. */
const BACKDROP = 'https://ik.imagekit.io/qcvroy8xpd/49a68260-acfd-4d36-89e6-bf55d57b39d2.png';

/** Width-matched WebP so phones don't download the desktop size. */
export function backdropUrl(px: number) {
  const w = px <= 900 ? 900 : px <= 1440 ? 1440 : 1920;
  return `${BACKDROP}?tr=w-${w},f-webp,q-78`;
}
