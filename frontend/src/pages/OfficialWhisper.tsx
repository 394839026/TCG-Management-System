/**
 * 官网底部隐藏文案：以极低透明度呈现，正常浏览时几乎不可见，
 * 细看或选中文本时可辨认。
 */
const WHISPER_LINES = [
  '天才们漫步繁星，凡庸却连一处脚印都无法追及。',
  '庸人只得学着独立行走，在跌倒爬起中度过碌碌一生。',
  '但失败的人生同样是人生，他们有权品尝至最后。',
  '只有无数次在失败中跌倒，庸人才能学会自己爬起。',
]

export function OfficialWhisper() {
  return (
    <div
      className="mx-auto max-w-6xl px-5 pb-5 text-center text-[11px] leading-relaxed text-slate-200 sm:px-8"
      style={{ opacity: 0.04 }}
    >
      {WHISPER_LINES.map(line => (
        <p key={line}>{line}</p>
      ))}
    </div>
  )
}
