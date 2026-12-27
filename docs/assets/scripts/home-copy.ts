/**
 * 首页安装命令复制按钮：由门面首页正文里的
 * `<script type="module" src="/assets/scripts/home-copy.ts"></script>` 引用。
 *
 * dev 下由 Vite 直接服务（原生 ESM）；build 时作为独立入口与客户端脚本并列打包，
 * 正文里的 src 会被改写为带 hash 的页面相对产物路径；SPA 换页回首页时，router
 * 的脚本复活机制会给该 module script 追加查询串强制重执行模块顶层代码——
 * 顶层调用绑定函数即可让每次回到首页都重新接线，按钮元素上的 data-bound
 * 标记防止同一元素被重复绑定。
 */

/** 按钮文案配置：data-label 为初始/恢复文案，data-done 为复制成功文案。 */
interface CopyButtonLabels {
  label: string
  done: string
}

/** 读取按钮 data 属性上的文案配置（缺省中文，供三语页面各写各的值）。 */
function readLabels(btn: HTMLElement): CopyButtonLabels {
  return {
    label: btn.getAttribute('data-label') ?? '复制',
    done: btn.getAttribute('data-done') ?? '已复制',
  }
}

/** 绑定复制按钮：点击写剪贴板，成功显示「已复制 ✓」、失败还原，2 秒后自动还原。 */
export function bindHomeCopyButton(): void {
  const btn = document.getElementById('home-install-copy')
  const cmd = document.getElementById('home-install-cmd')
  if (!(btn instanceof HTMLElement) || !(cmd instanceof HTMLElement)) return
  if (btn.getAttribute('data-bound') === '1') return
  btn.setAttribute('data-bound', '1')
  const { label, done } = readLabels(btn)
  let timer = 0
  btn.addEventListener('click', () => {
    void navigator.clipboard.writeText(cmd.textContent ?? '').then(
      () => {
        btn.textContent = `${done} ✓`
        btn.setAttribute('data-copied', 'true')
      },
      () => {
        btn.textContent = label
      },
    )
    window.clearTimeout(timer)
    timer = window.setTimeout(() => {
      btn.textContent = label
      btn.removeAttribute('data-copied')
    }, 2000)
  })
}

bindHomeCopyButton()
