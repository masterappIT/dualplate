import { reactive } from 'vue'
import { useMessage } from 'wot-design-uni'
import { pushLayer, closeOnBack } from './back-close'

// 選單與確認框一律用 Wot Design Uni（docs/design-system.md 第 159 行：用它的操作，外觀跟本產品），不用系統原生的 showActionSheet／showModal。
// 每頁放一個 <wd-action-sheet> 和一個 <wd-message-box />，由這裏的函數驅動。
// 安卓返回鍵會先關掉打開中的選單或確認框（lib/back-close.js；頁面要呼叫 useBackClose()），結果等於點了框外。

// 底部選單：choose(標題, 選項) 回傳選中的序號，取消回傳 -1。選項可以是文字，或 { title, sub }（sub 是說明）。
export function useChoice() {
  const sheet = reactive({ show: false, title: '', actions: [] })
  let pending = null, closedAt = 0
  async function choose(title, items) {
    // 上一個選單剛收起（例如連續兩層選單），等動畫完成再打開，避免畫面閃動
    const wait = 300 - (Date.now() - closedAt)
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait))
    return new Promise(resolve => {
      pending = resolve
      Object.assign(sheet, { title: title || '', actions: items.map(item => typeof item === 'string' ? { name: item } : { name: item.title, subname: item.sub || '' }), show: true })
    })
  }
  const settle = index => { const resolve = pending; pending = null; if (resolve) resolve(index) }
  function onSelect({ index }) { settle(index) }
  function onClose() { closedAt = Date.now(); settle(-1) }
  // 用程式收起時 Wot 不會發出 close，這裏自己補上
  closeOnBack(() => sheet.show, () => { sheet.show = false; onClose() })
  return { sheet, choose, onSelect, onClose }
}

// 確認框：ask() 回傳 'confirm'、'cancel'（按了取消鍵）或 'modal'（點了框外關閉）；notice() 只有一個按鍵。
// 按鈕用本產品的小圓角，不用 Wot 預設的膠囊形
const square = { round: false }

export function useConfirm(selector) {
  const message = selector ? useMessage(selector) : useMessage()
  // 打開期間登記返回鍵；Wot 用程式關閉時不會回傳結果，所以由這裏回傳 onBack
  function guarded(open, onBack) {
    return new Promise(resolve => {
      let done = false
      const finish = result => { if (done) return; done = true; remove(); resolve(result) }
      const remove = pushLayer(() => { message.close(); finish(onBack) })
      open().then(finish)
    })
  }
  // danger：不能復原的操作（例如註銷帳號），確認鍵用紅色
  const ask = ({ title, msg = '', ok = '確認', cancel = '取消', danger = false }) => guarded(() => message.confirm({ title, msg, confirmButtonText: ok, cancelButtonText: cancel, closeOnClickModal: true, confirmButtonProps: danger ? { ...square, type: 'error' } : square, cancelButtonProps: square })
    .then(() => 'confirm').catch(result => result?.action || 'modal'), 'modal')
  // locked：只能按確認鍵（例如必須更新），點框外和返回鍵都關不了
  const notice = ({ title, msg = '', ok = '知道了', locked = false }) => {
    const open = () => message.alert({ title, msg, confirmButtonText: ok, confirmButtonProps: square, closeOnClickModal: !locked }).catch(() => {})
    return locked ? open() : guarded(open, undefined)
  }
  return { ask, notice }
}
