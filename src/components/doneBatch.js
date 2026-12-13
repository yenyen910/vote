export async function executeDoneBatch({
  items,
  triggerBtn,
  runOneFn,
  onConfirmed,
  onItemDone,
}) {
  if (!items?.length) return null

  const oldText = triggerBtn?.textContent
  const wasDisabled = triggerBtn?.disabled ?? false
  if (triggerBtn) {
    triggerBtn.disabled = true
    triggerBtn.textContent = 'Đang kiểm tra...'
  }

  try {
    onConfirmed?.()
    let latestState = null
    for (let index = 0; index < items.length; index += 1) {
      if (triggerBtn) {
        triggerBtn.textContent = items.length > 1
          ? `Đang Done (${index + 1}/${items.length})...`
          : 'Đang lưu...'
      }
      latestState = await runOneFn(items[index])
      onItemDone?.(latestState, items[index], index)
    }

    return { latestState }
  } finally {
    if (triggerBtn) {
      triggerBtn.textContent = oldText
      triggerBtn.disabled = wasDisabled
    }
  }
}
