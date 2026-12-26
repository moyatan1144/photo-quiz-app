/** 写真を縮小して JPEG の data URL にする（Firestore 1MB 制限・通信量対策） */
export async function compressImage(file: File | Blob, maxSide = 1280, quality = 0.7): Promise<string> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  return canvas.toDataURL('image/jpeg', quality);
}

const readAsDataURL = (file: Blob) => new Promise<string>((ok, ng) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result));
  r.onerror = () => ng(r.error);
  r.readAsDataURL(file);
});
/** data URL のおおよそのバイト数 */
const dataUrlBytes = (u: string) => Math.round((u.length - u.indexOf(',') - 1) * 0.75);

/**
 * AI に送る写真を小さくする（スマホの写真は数MBあるため）。
 * - 縦横の向きをスマホの記録どおりに直し、長い辺を maxSide 以下の JPEG にする
 * - 小さくした方が大きくなったとき・読めないとき（HEIC を読めないブラウザなど）は元の写真のまま
 */
export async function shrinkPhoto(file: File | Blob, maxSide = 1600, quality = 0.8): Promise<string> {
  try {
    const small = await compressImage(file, maxSide, quality);
    return file.size && dataUrlBytes(small) > file.size ? await readAsDataURL(file) : small;
  } catch {
    return readAsDataURL(file);
  }
}
