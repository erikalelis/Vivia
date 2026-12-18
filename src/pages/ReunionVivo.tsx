import { useEffect, useRef, useState } from 'react';
import Icon from '@/components/Icon';
import { CaptureError, startLiveCapture, systemAudioSupported, type LiveCapture, type LiveSource } from '@/live/capture';
import { translateLive } from '@/services/language';
import type { LiveLine } from '@/domain/language';

interface Entry { id: number; line: LiveLine }
const MAX_LINES = 4; // se ve todo junto en la pantalla, sin bajar ni tocar nada

/**
 * Reunión en otro idioma (por ejemplo en inglés): escucha y va mostrando la traducción al español en letra grande.
 * Lo último que se dijo aparece arriba y las frases anteriores quedan más chicas debajo (solo las últimas).
 * Silencioso y con la pantalla oscura. No guarda ningún audio.
 */
export default function ReunionVivo({ onClose }: { onClose: () => void }) {
  const [source, setSource] = useState<LiveSource>(systemAudioSupported() ? 'sistema' : 'microfono');
  const [target, setTarget] = useState<'es' | 'pt'>('es');
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [warn, setWarn] = useState<string | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [pending, setPending] = useState(0);
  const [level, setLevel] = useState(0);
  const [showOriginal, setShowOriginal] = useState(true);
  const cap = useRef<LiveCapture | null>(null);
  const lock = useRef<WakeLockSentinel | null>(null);
  const context = useRef('');
  const nextId = useRef(1);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const targetRef = useRef<'es' | 'pt'>('es');
  targetRef.current = target;

  useEffect(() => () => { cap.current?.stop(); void lock.current?.release().catch(() => undefined); }, []);

  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => setLevel(cap.current?.level() ?? 0), 300);
    const onVis = () => { if (document.visibilityState === 'visible') void navigator.wakeLock?.request('screen').then((l) => { lock.current = l; }).catch(() => undefined); };
    document.addEventListener('visibilitychange', onVis);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', onVis); };
  }, [running]);

  function handleUtterance(pcm: Float32Array) {
    setPending((n) => n + 1);
    // Se traducen de a una, en orden, para que no se mezclen.
    queue.current = queue.current.then(async () => {
      try {
        const line = await translateLive(pcm, targetRef.current, context.current);
        setWarn(null);
        if (!line) return;
        context.current = `${context.current}\n${line.heard}`.slice(-2500);
        setEntries((p) => [{ id: nextId.current++, line }, ...p].slice(0, MAX_LINES));
      } catch (e) {
        setWarn(e instanceof Error && e.message ? e.message : 'Se cortó la conexión un momento.');
      } finally {
        setPending((n) => Math.max(0, n - 1));
      }
    });
  }

  async function start() {
    setErr(null);
    try {
      // Frases más cortas que en la entrevista: la traducción aparece enseguida, sin esperar a que termine de hablar.
      cap.current = await startLiveCapture(source, handleUtterance, () => { setRunning(false); setErr('Se dejó de compartir el audio.'); }, { silenceSec: 0.7, maxSec: 10, minVoiceSec: 0.5 });
      try { lock.current = (await navigator.wakeLock?.request('screen')) ?? null; } catch { /* sin bloqueo de pantalla */ }
      setEntries([]); context.current = '';
      setRunning(true);
    } catch (e) {
      setErr(e instanceof CaptureError ? e.message : 'No pude empezar a escuchar.');
    }
  }

  function stop() {
    cap.current?.stop(); cap.current = null;
    void lock.current?.release().catch(() => undefined); lock.current = null;
    setRunning(false);
  }

  if (!running) {
    return (
      <div className="flex flex-col gap-4">
        <div className="card flex flex-col gap-3">
          <p className="font-bold">Traducir la reunión en vivo</p>
          <p className="text-[15px] text-muted">Vivia escucha la reunión en inglés (u otro idioma) y te va mostrando lo que dicen, traducido, en letra grande. No hace falta tocar nada mientras tanto.</p>
          <p className="text-sm font-semibold">¿Qué escucha?</p>
          <div className="flex flex-col gap-2">
            <button className={`card !p-3 text-left ${source === 'sistema' ? '!border-berry' : ''}`} disabled={!systemAudioSupported()} aria-pressed={source === 'sistema'} onClick={() => setSource('sistema')}>
              <span className="font-bold">El audio de la reunión (recomendado)</span>
              <span className="block text-sm text-muted">{systemAudioSupported() ? 'Escucha a los participantes de la videollamada. Desde la computadora, con Chrome o Edge.' : 'No disponible en este dispositivo: funciona desde una computadora con Chrome o Edge.'}</span>
            </button>
            <button className={`card !p-3 text-left ${source === 'microfono' ? '!border-berry' : ''}`} aria-pressed={source === 'microfono'} onClick={() => setSource('microfono')}>
              <span className="font-bold">El micrófono</span>
              <span className="block text-sm text-muted">Para reuniones presenciales o para usar desde el celular, apoyado cerca de quien habla.</span>
            </button>
          </div>
          {source === 'sistema' && <p className="rounded-2xl bg-mist p-3 text-sm text-muted">Al empezar, el navegador te pide qué compartir: elegí la <strong>pestaña o ventana de la reunión</strong> y marcá <strong>“Compartir audio”</strong>.</p>}
          <p className="text-sm font-semibold">Traducir a</p>
          <div className="grid grid-cols-2 gap-1 rounded-full bg-line p-1" role="radiogroup" aria-label="Idioma de la traducción">
            {([['es', 'Español'], ['pt', 'Portugués']] as const).map(([k, label]) => (
              <button key={k} role="radio" aria-checked={target === k} onClick={() => setTarget(k)}
                className={`min-h-[44px] rounded-full px-3 text-sm font-bold transition ${target === k ? 'bg-white text-berry shadow-calma' : 'text-muted'}`}>{label}</button>
            ))}
          </div>
          {err && <p className="rounded-2xl bg-terracota-soft px-4 py-3 text-sm font-semibold text-terracota" role="alert">{err}</p>}
          <button className="btn-primary !min-h-[56px]" onClick={() => void start()}><Icon name="translate" size={22} />Empezar a traducir</button>
          <button className="btn-ghost" onClick={onClose}>Volver</button>
        </div>
        <p className="px-1 text-xs text-muted">Hacé una prueba antes de la reunión importante. La traducción aparece 2 a 4 segundos después de que habla la otra persona y necesita internet. No se guarda ningún audio.</p>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#0B0A10] text-[#E9E4EE]">
      <div className="flex items-center justify-between px-5 pt-4 text-xs text-[#8C8598]">
        <span className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-[#6FD3C9]" style={{ opacity: 0.35 + Math.min(level * 12, 0.65) }} />
          {pending > 0 ? 'Traduciendo…' : 'Escuchando'}
        </span>
        <span className="flex items-center gap-1">
          <button className="min-h-[36px] px-2 text-[#8C8598]" onClick={() => setShowOriginal((v) => !v)}>{showOriginal ? 'Ocultar original' : 'Ver original'}</button>
          <button className="min-h-[36px] px-2 text-[#8C8598]" onClick={stop}>Terminar</button>
        </span>
      </div>
      {warn && <p className="px-5 pt-1 text-xs text-[#E7A0A0]">{warn}</p>}
      <div className="flex-1 overflow-hidden px-5 pb-6 pt-5">
        {entries.length === 0 && <p className="mt-10 text-center text-lg text-[#8C8598]">Esperando que alguien hable…</p>}
        {entries.map((e, i) => (
          <div key={e.id} className={`mb-5 ${i === 0 ? '' : i === 1 ? 'opacity-60' : 'opacity-35'}`}>
            <p className={`font-semibold leading-snug ${i === 0 ? 'text-[2.1rem]' : 'text-xl'}`}>{e.line.translation}</p>
            {showOriginal && !e.line.sameLang && i < 2 && <p className="mt-1 text-sm text-[#6B6480]">{e.line.heard}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}
