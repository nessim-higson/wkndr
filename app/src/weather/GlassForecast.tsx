import { GLASS_PATTERNS } from '../lib/card-material'
import { useDialogA11y } from '../lib/useDialogA11y'
import { GLASS_LABELS, GLASS_SCENES, type GlassScene } from './glass'
import type { WeekendWx } from './modes'
import { PHASES, PHASE_LABELS, type Phase } from './daylight'

export function GlassForecast({ glassOnly, onGlassOnly, settings = false, sun = null, onSun, open, onClose, weekend, live, label, preview, onPreview, moving, onMoving, shell, onShell, face, onFace, finish, onFinish, menu, onMenu }: {
  glassOnly: boolean; onGlassOnly: (v: boolean) => void;
  settings?: boolean;
  shell:string; onShell:(v:string)=>void; face:string; onFace:(v:string)=>void; finish:string; onFinish:(v:string)=>void;
  menu:string; onMenu:(v:string)=>void;
  open: boolean; onClose: () => void; weekend: WeekendWx | null; live: boolean; label?: string;
  preview: GlassScene | null; onPreview: (scene: GlassScene | null) => void;
  moving: boolean; onMoving: (moving: boolean) => void;
  sun?: Phase | null; onSun?: (phase: Phase | null) => void;
}) {
  const ref = useDialogA11y<HTMLDivElement>(open, onClose)
  if (!open) return null
  return <div className="glass-forecast-backdrop" onClick={onClose}>
    <div className="glass-forecast" ref={ref} role="dialog" aria-modal="true" aria-labelledby="glass-forecast-title" tabIndex={-1} onClick={e => e.stopPropagation()}>
      <div className="glass-forecast-head"><h2 id="glass-forecast-title">{settings ? 'Prototype settings' : 'Weekend forecast'}</h2><button onClick={onClose}>Done</button></div>
      {settings && <div className="glass-study">
        <label>Interface<select value={shell} onChange={e=>onShell(e.target.value)}><option value="open">A · Open header</option><option value="floating">B · Floating glass</option></select></label>
        <label>Menu material<select value={menu} onChange={e=>onMenu(e.target.value)}><option value="clear">Clear glass</option><option value="frosted">Frosted glass</option><option value="smoked">Smoked glass</option></select></label>
        <label className="glass-motion"><input type="checkbox" checked={glassOnly} onChange={e => onGlassOnly(e.target.checked)} />Show only cards without photos</label>
        <p className="glass-forecast-note">Compare the glass using real events that have no photograph. Turn off to return to the full deck.</p>
        <label>No-photo material<select value={face} onChange={e=>onFace(e.target.value)}><option value="glass-opal">Opal glass</option><option value="glass-smoked">Smoked glass</option><option value="glass-frosted">Frosted glass</option><option value="emboss-ivory">Blind emboss</option><option value="house">House face (type)</option></select></label>
        {face.startsWith('glass') && <label>Glass finish<select value={finish} onChange={e=>onFinish(e.target.value)}><option value="auto">Varies by card</option>{GLASS_PATTERNS.map(p=><option key={p} value={p}>{p}</option>)}</select></label>}
      </div>}
      {!settings && <>
      <p className="glass-forecast-date">{live ? label || 'This weekend' : 'Forecast unavailable'}</p>
      {live && weekend?.days.length ? <dl className="glass-days">{weekend.days.map(d =>
        <div key={d.key}><dt>{d.label}</dt><dd>{d.hi}° / {d.lo}°<span>{d.pop}% rain chance</span></dd></div>
      )}</dl> : <p>The live forecast has not loaded. The background is a visual fallback.</p>}
      <p className="glass-forecast-note">Daily forecast from <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>. Rain chance describes the day, not how hard or when it will rain.</p>
      </>}
      {settings && <div className="glass-study">
        <label htmlFor="glass-appearance">Atmosphere</label>
        <select id="glass-appearance" value={preview ?? 'forecast'} onChange={e => onPreview(e.target.value === 'forecast' ? null : e.target.value as GlassScene)}>
          <option value="forecast">Current Amsterdam weather</option>
          {GLASS_SCENES.map(s => <option key={s} value={s}>{GLASS_LABELS[s]}</option>)}
        </select>
        <div className="atmosphere-options" aria-label="Background previews">{GLASS_SCENES.map(s => <button key={s} className="atmosphere-option" data-scene={s} aria-pressed={preview === s} onClick={() => onPreview(s)}><span className="atmosphere-swatch" aria-hidden /><span>{GLASS_LABELS[s]}</span></button>)}</div>
        <p className="glass-forecast-note">Background follows a timestamped current Amsterdam model estimate. Other choices are appearance previews only. Cards stay ranked for the weekend forecast.</p>
        <label htmlFor="glass-sun">Time of day</label>
        <select id="glass-sun" value={sun ?? 'now'} onChange={e => onSun?.(e.target.value === 'now' ? null : e.target.value as Phase)}>
          <option value="now">Now — the sun where it is</option>
          {PHASES.map(p => <option key={p} value={p}>{PHASE_LABELS[p]}</option>)}
        </select>
        <p className="glass-forecast-note">The sun grades every sky by its real altitude over the city: rain at night is dark rain, still raining. A clear sky changes plate with the hour — golden hour, dusk, a moon.</p>
        <label className="glass-motion"><input type="checkbox" checked={moving} onChange={e => onMoving(e.target.checked)} />The sky moves</label>
        <p className="glass-forecast-note">Clouds drift with the wind, the light breathes, rain falls behind the glass and a few drops let go and run; tilt the phone and the sky answers. Off when Reduce Motion is on, or with ?motion=0.</p>
      </div>}
    </div>
  </div>
}
