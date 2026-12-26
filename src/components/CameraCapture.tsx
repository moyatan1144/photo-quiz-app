import { useEffect, useRef, useState } from 'react';

/**
 * アプリの中のカメラ（続けて何枚も撮れる）。
 * スマホのブラウザによってはファイル選択の「カメラ」指定が効かず写真の一覧が開くため、カメラを直接使う。
 * onDone(撮った写真)：「撮り終わった」は撮った分、「やめる」は 0 枚。
 * onFail()：カメラが使えない（許可されない・対応していない）とき
 */
export default function CameraCapture({ max, label, onDone, onFail }: {
  max: number; label: string; onDone: (shots: Blob[]) => void; onFail: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [ready, setReady] = useState(false);
  const [shots, setShots] = useState<{ blob: Blob; url: string }[]>([]);
  const [flash, setFlash] = useState(false);

  const stop = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  useEffect(() => {
    let off = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
        const s = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false,
        });
        if (off) { s.getTracks().forEach((t) => t.stop()); return; }
        stream.current = s;
        if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => {}); }
        setReady(true);
      } catch {
        if (!off) onFail();
      }
    })();
    return () => { off = true; stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => shots.forEach((s) => URL.revokeObjectURL(s.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

  function shoot() {
    const v = video.current;
    if (!v || !v.videoWidth || shots.length >= max) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d')!.drawImage(v, 0, 0);
    c.toBlob((b) => { if (b) setShots((cur) => [...cur, { blob: b, url: URL.createObjectURL(b) }]); }, 'image/jpeg', 0.9);
    setFlash(true); setTimeout(() => setFlash(false), 100);
  }
  function remove(i: number) {
    URL.revokeObjectURL(shots[i].url);
    setShots(shots.filter((_, j) => j !== i));
  }
  function finish(keep: boolean) {
    stop();
    onDone(keep ? shots.map((s) => s.blob) : []);
  }
  const full = shots.length >= max;

  return (
    <div className="camera">
      <div className="camera-top">
        <button className="camera-text" onClick={() => finish(false)}>やめる</button>
        <span>{shots.length}/{max}</span>
        <button className="camera-text strong" disabled={!shots.length} onClick={() => finish(true)}>撮り終わった</button>
      </div>
      <div className="camera-view">
        <video ref={video} playsInline muted />
        {!ready && <p className="camera-wait">カメラを準備しています…</p>}
        {flash && <div className="camera-flash" />}
      </div>
      {shots.length > 0 && (
        <div className="camera-shots">
          {shots.map((s, i) => (
            <div key={s.url} className="camera-shot">
              <img src={s.url} alt={`${i + 1}枚目`} />
              <button aria-label="消す" onClick={() => remove(i)}>×</button>
            </div>
          ))}
        </div>
      )}
      <div className="camera-bottom">
        <button className="shutter" aria-label="撮る" disabled={!ready || full} onClick={shoot} />
        <p>{full ? `${max}枚まで撮りました` : `${label}が全部写るようにして、ボタンを押す（続けて何枚でも）`}</p>
      </div>
    </div>
  );
}
