/** 同一 Hook 实例只允许一个交易执行，避免 React 状态尚未刷新时双击重复发送。 */
export function createTransactionGate() {
  let busy = false;
  return {
    enter(): boolean {
      if (busy) return false;
      busy = true;
      return true;
    },
    leave(): void {
      busy = false;
    },
  };
}
