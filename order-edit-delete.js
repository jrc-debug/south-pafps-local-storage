// --- Order Edit/Delete Functions (top-level, not nested)
function editOrderModal(orderId) {
  fetch(`${API_BASE_URL}/orders/${orderId}`)
    .then(res => res.json())
    .then(order => {
      const item = order.items && order.items[0] ? order.items[0] : {};
      showModal(`<div class="modal-header"><h2>Edit Order</h2><button class="btn-close-modal" onclick="closeModal()">✕</button></div>
        <div class="modal-body">
          <div class="form-group"><label>Quantity</label><input id="edit-order-qty" class="form-control" type="number" min="1" value="${item.quantity || 1}"></div>
          <div class="form-group"><label>Due Date</label><input id="edit-order-due" class="form-control" type="date" value="${order.due_date ? order.due_date.slice(0,10) : ''}"></div>
          <div class="form-group"><label>Notes</label><textarea id="edit-order-notes" class="form-control">${order.notes || ''}</textarea></div>
        </div>
        <div class="modal-footer"><button class="btn btn-outline" onclick="closeModal()">Cancel</button><button class="btn btn-maroon" onclick="confirmEditOrder('${orderId}')">Save</button></div>`);
    })
    .catch(() => showToast('Failed to load order.', 'error'));
}

function confirmEditOrder(orderId) {
  const qty = parseInt(document.getElementById('edit-order-qty').value) || 1;
  const due_date = document.getElementById('edit-order-due').value || null;
  const notes = document.getElementById('edit-order-notes').value;
  fetch(`${API_BASE_URL}/orders/${orderId}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [{ quantity: qty }],
        due_date,
        notes
      })
    })
    .then(res => {
      if (!res.ok) throw new Error('Failed to update order');
      return res.json();
    })
    .then(() => {
      closeModal();
      showToast('Order updated!', 'success');
      renderOrders();
    })
    .catch(() => showToast('Failed to update order.', 'error'));
}

function voidOrderModal(orderId) {
  showModal(`<div class="modal-header"><h2>Delete Order</h2><button class="btn-close-modal" onclick="closeModal()">✕</button></div>
    <div class="modal-body">
      <div class="alert alert-error-box">⚠️ This will cancel the order and release reserved stock.</div>
      <div class="form-group"><label>Reason (required)</label><input id="void-order-reason" class="form-control" placeholder="Reason for cancellation..."></div>
    </div>
    <div class="modal-footer"><button class="btn btn-outline" onclick="closeModal()">Cancel</button><button class="btn btn-danger" onclick="confirmVoidOrder('${orderId}')">Delete</button></div>`);
}

function confirmVoidOrder(orderId) {
  const reason = document.getElementById('void-order-reason').value.trim();
  if (!reason) { showToast('Reason required!', 'error'); return; }
  fetch(`${API_BASE_URL}/orders/${orderId}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'cancelled', notes: reason })
    })
    .then(res => {
      if (!res.ok) throw new Error('Failed to cancel order');
      return res.json();
    })
    .then(() => {
      closeModal();
      showToast('Order cancelled.', 'warning');
      renderOrders();
    })
    .catch(() => showToast('Failed to cancel order.', 'error'));
}
