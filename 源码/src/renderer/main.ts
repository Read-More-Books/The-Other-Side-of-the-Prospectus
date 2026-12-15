import './styles.css';
import './styles.design.css';
import './styles.v3.css';
import './styles.v4.css';
import './styles.title-a.css';
import './styles.event-a.css';
import './styles.plan-desk.css';
import { GameApp } from './app';
import { createPlatform, isDesktop } from './platform/adapter';
import { toast } from './ui';

/** 运行期错误不白屏：用顶部提示条告知玩家，具体堆栈留在控制台。 */
let lastErrorText = '';
function reportError(message: string): void {
  const text = (message || '未知错误').slice(0, 160);
  if (text === lastErrorText) return;
  lastErrorText = text;
  console.error('[renderer]', message);
  toast(`发生错误：${text}`, 6000);
}

window.addEventListener('error', (event) => reportError(event.message));
window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  reportError(reason instanceof Error ? reason.message : String(reason));
});

function setupWindowBar(): void {
  const bar = document.getElementById('windowbar');
  if (!bar) return;
  if (!isDesktop()) {
    bar.remove();
    return;
  }
  const platform = createPlatform();
  const mark = document.getElementById('wb-mark');
  const min = document.getElementById('wb-min');
  const max = document.getElementById('wb-max');
  const close = document.getElementById('wb-close');

  min?.addEventListener('click', () => platform.app.minimize());
  max?.addEventListener('click', () => platform.app.maximizeToggle());
  close?.addEventListener('click', () => platform.app.close());

  // 拖拽区是 non-client frame，双击由系统处理；品牌区显式 no-drag 以便菜单/双击可达。
  mark?.addEventListener('dblclick', () => platform.app.maximizeToggle());
  mark?.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    platform.app.showSystemMenu();
  });

  platform.app.onMaximizedChange((maximized) => {
    if (!max) return;
    max.setAttribute('aria-label', maximized ? '还原' : '最大化');
    max.setAttribute('title', maximized ? '还原' : '最大化');
    bar.dataset.maximized = maximized ? 'true' : 'false';
  });
}

setupWindowBar();
const app = new GameApp();
void app.boot();
