import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ImagePlus, RotateCcw, Sparkles } from 'lucide-react';
import type { MotifKey } from '../../../domain/types';
import { pathAt, type Root, type Row } from '../model';
import { MAP_THEMES } from '../mapThemes';
import { CosmosCanvas } from './CosmosCanvas';
import { ThemedMapCanvas } from './ThemedMapCanvas';
import {
  LAYER_RGB,
  buildCosmos, type CosmosLevel, type CosmosNode,
} from './cosmosModel';
import './cosmos.css';

type Props = {
  root: Root;
  rows: Row[];
  selected: string | null;
  hasDetails: boolean;
  motif?: MotifKey;
  onSelect: (relative: string | null) => void;
  onActivate: (row: Row) => void;
  onRefresh: () => void;
};

export function CosmosView({ root, rows, selected, hasDetails, motif = 'starAtlas', onSelect, onActivate, onRefresh }: Props) {
  const theme = MAP_THEMES[motif];
  const data = useMemo(() => buildCosmos(rows, root, motif), [rows, root, motif]);
  const [level, setLevel] = useState<CosmosLevel>(0);
  const [labels, setLabels] = useState(false);
  const [spin, setSpin] = useState(true);
  const [glow, setGlow] = useState(true);
  const [tour, setTour] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const [hover, setHover] = useState<{ node: CosmosNode; x: number; y: number } | null>(null);
  const [backgroundUrl, setBackgroundUrl] = useState<string>();
  const bgRef = useRef<string>();
  const fileRef = useRef<HTMLInputElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => { if (bgRef.current) URL.revokeObjectURL(bgRef.current); }, []);
  useEffect(() => {
    if (!tour) return;
    const timer = window.setInterval(() => {
      setLevel(prev => {
        if (prev >= 3) { setTour(false); return 0; }
        return (prev + 1) as CosmosLevel;
      });
    }, 3200);
    return () => window.clearInterval(timer);
  }, [tour]);

  const onSelectNode = useCallback((relative: string | null) => {
    onSelect(relative);
    if (relative) setHover(null);
  }, [onSelect]);

  const onActivateNode = useCallback((node: CosmosNode) => {
    onActivate(node.row);
  }, [onActivate]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!hostRef.current?.isConnected) return;
      if ((e.target as HTMLElement)?.closest('input,textarea,[contenteditable=true]')) return;
      if (e.key >= '0' && e.key <= '3') {
        e.preventDefault();
        setTour(false);
        setLevel(Number(e.key) as CosmosLevel);
      } else if (e.key === 'Escape') {
        setHover(null);
        onSelect(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onSelect]);

  const chooseBackground = (file?: File) => {
    if (!file || !file.type.startsWith('image/')) return;
    if (bgRef.current) URL.revokeObjectURL(bgRef.current);
    const url = URL.createObjectURL(file);
    bgRef.current = url;
    setBackgroundUrl(url);
  };

  const stats = data.stats;
  const layerRgb = theme.layerRgb;
  const common = {
    data, level,
    onLevel: (lv: CosmosLevel) => { setTour(false); setLevel(lv); },
    labels, spin, glow, backgroundUrl,
    selected,
    onSelect: onSelectNode,
    onActivate: onActivateNode,
    onHover: (node: CosmosNode | null, point: { x: number; y: number } | null) => setHover(node && point ? { node, x: point.x, y: point.y } : null),
    resetSignal,
  };
  return <div ref={hostRef} className="fm-cosmos" data-cosmos-level={level} data-map-theme={motif}>
    {motif === 'starAtlas'
      ? <CosmosCanvas {...common}/>
      : <ThemedMapCanvas key={motif} motif={motif} {...common}/>}

    <div className="fm-cosmos-title">
      <div className="fm-cosmos-title-row"><span className="fm-cosmos-spark"/><h1>{theme.title}</h1>
        <button type="button" className="fm-cosmos-ghost" onClick={() => setLabels(v => !v)} aria-pressed={labels}>标签</button></div>
      <p>{theme.subtitle}{root.name}</p>
      <div className="fm-cosmos-state"><i/><b>{theme.levels[level].name}</b><span>{stats.total} 个节点 · {stats.folders} 个目录</span></div>
    </div>

    <div className="fm-cosmos-side">
      {!hasDetails && <aside className="fm-cosmos-panel" aria-label="地图概览">
        <h2>{theme.title}概览</h2>
        <p>{theme.overview}</p>
        <ul className="fm-cosmos-layers">
          {theme.layerInfo.map(l => <li key={l.key} className={level !== 0 && level !== l.level ? 'off' : ''} style={{ '--c': layerRgb[l.key] } as CSSProperties}>
            <button type="button" onClick={() => { setTour(false); setLevel(l.level); }}>
              <i/><span><b>{l.title} · {stats[l.key]}</b><small>{l.desc}</small></span>
            </button>
          </li>)}
        </ul>
        <div className="fm-cosmos-note">{stats.hidden > 0 ? `另有 ${stats.hidden} 个条目超出容量，缩小筛选范围后可查看。` : `已关联项目 ${stats.linked} 项 · 有变动 ${stats.changed} 项`}</div>
      </aside>}
      <section className="fm-cosmos-options">
        <div className="fm-cosmos-options-head"><h3>显示选项</h3>
          <label><input type="checkbox" checked={labels} onChange={e => setLabels(e.target.checked)}/>标签</label>
          <label><input type="checkbox" checked={spin} onChange={e => setSpin(e.target.checked)}/>旋转</label>
        </div>
        <div className="fm-cosmos-options-row">
          <button type="button" className={glow ? 'on' : ''} onClick={() => setGlow(v => !v)}>柔光 · {glow ? '开' : '关'}</button>
          <button type="button" onClick={() => fileRef.current?.click()}><ImagePlus size={12}/>背景图</button>
          {backgroundUrl && <button type="button" onClick={() => { if (bgRef.current) URL.revokeObjectURL(bgRef.current); bgRef.current = undefined; setBackgroundUrl(undefined); }}>清除</button>}
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={e => { chooseBackground(e.target.files?.[0]); e.target.value = ''; }}/>
        </div>
      </section>
    </div>

    <nav className="fm-cosmos-dock" aria-label="地图层级">
      <div className="fm-cosmos-lv">
        {theme.levels.map(l => <button key={l.key} type="button" className={level === l.key ? 'on' : ''}
          style={{ '--c': layerRgb[l.key === 3 ? 'inner' : l.key === 2 ? 'middle' : l.key === 1 ? 'outer' : 'field'] } as CSSProperties}
          onClick={() => { setTour(false); setLevel(l.key); }}>{l.name}</button>)}
      </div>
      <span className="fm-cosmos-sep"/>
      <button type="button" onClick={onRefresh}>刷新目录</button>
      <button type="button" className={glow ? 'on' : ''} onClick={() => setGlow(v => !v)}>柔光 · {glow ? '开' : '关'}</button>
      <button type="button" className={tour ? 'on' : ''} onClick={() => setTour(v => !v)}><Sparkles size={12}/>逐层导览</button>
      <button type="button" onClick={() => { setTour(false); setResetSignal(n => n + 1); }}><RotateCcw size={12}/>复位视角</button>
    </nav>

    {hover && <div className="fm-cosmos-hovercard" style={{ left: Math.min(hover.x + 14, window.innerWidth - 280), top: Math.min(hover.y + 14, window.innerHeight - 110) }}>
      <b>{hover.node.row.name}</b>
      <p>{hover.node.row.folder ? '文件夹' : '文件'} · {theme.layerInfo.find(l => l.key === hover.node.layer)?.title ?? theme.fallbackLayer}</p>
      <span>{pathAt(root.root, hover.node.row.relative)}</span>
    </div>}
  </div>;
}
