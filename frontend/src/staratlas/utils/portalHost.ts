/** 星图挂载容器：弹窗 portal 与主题变量限定在 #staratlas-root，避免污染官网全局样式 */
export function getSgRoot(): HTMLElement {
  return document.getElementById('staratlas-root') ?? document.body;
}
