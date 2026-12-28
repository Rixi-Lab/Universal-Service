(function () {
  var items = [];
  var body = document.getElementById('itemsBody');
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function render() {
    if (!items.length) {
      body.innerHTML = '<tr><td colspan="5" class="muted">No items added yet. Add a product or service above.</td></tr>';
    } else {
      body.innerHTML = items.map(function (it, i) {
        return '<tr><td><strong>' + esc(it.name) + '</strong>' +
          (it.stock !== undefined ? '<br><small class="muted">Stock: ' + it.stock + '</small>' : '') + '</td>' +
          '<td><input type="number" step="any" min="0" value="' + it.qty + '" onchange="updateItem(' + i + ',\'qty\',this.value)" style="width:80px"></td>' +
          '<td><input type="number" step="0.01" min="0" value="' + it.rate + '" onchange="updateItem(' + i + ',\'rate\',this.value)" style="width:100px"></td>' +
          '<td><strong>Rs. ' + (it.qty * it.rate).toFixed(2) + '</strong></td>' +
          '<td><button type="button" class="btn btn-sm btn-red" onclick="removeItem(' + i + ')">Remove</button></td></tr>';
      }).join('');
    }
    var subtotal = items.reduce(function (s, i) { return s + i.qty * i.rate; }, 0);
    var dType = document.getElementById('discountType').value;
    var dVal = parseFloat(document.getElementById('discountValue').value) || 0;
    var discount = dType === 'percent' ? subtotal * dVal / 100 : dVal;
    discount = Math.min(discount, subtotal);
    var gst = 0;
    if (window.GST_ENABLED && subtotal > 0) {
      var ratio = (subtotal - discount) / subtotal;
      gst = items.reduce(function (s, i) { return s + i.qty * i.rate * ratio * (i.gstPercent || 0) / 100; }, 0);
    }
    var total = Math.round(subtotal - discount + gst);
    document.getElementById('grandTotal').textContent = total.toLocaleString('en-IN');
    document.getElementById('totalNote').textContent =
      '(Subtotal Rs. ' + subtotal.toFixed(2) + (discount ? ', Discount Rs. ' + discount.toFixed(2) : '') +
      (gst ? ', GST Rs. ' + gst.toFixed(2) : '') + ')';
    document.getElementById('itemsJson').value = JSON.stringify(items.map(function (i) {
      return { type: i.type, refId: i.refId, name: i.name, qty: i.qty, rate: i.rate };
    }));
  }
  window.updateItem = function (i, field, val) { items[i][field] = parseFloat(val) || 0; render(); };
  window.removeItem = function (i) { items.splice(i, 1); render(); };
  function addItem(item) {
    var found = items.find(function (i) { return i.type === item.type && i.refId && i.refId === item.refId && i.rate === item.rate; });
    if (found) found.qty += item.qty; else items.push(item);
    render();
  }
  var search = document.getElementById('productSearch');
  var results = document.getElementById('searchResults');
  var timer;
  search.addEventListener('input', function () {
    clearTimeout(timer);
    timer = setTimeout(function () {
      fetch('/admin/billing/search-items?q=' + encodeURIComponent(search.value))
        .then(function (r) { return r.json(); })
        .then(function (data) {
          if (!data.products.length) { results.style.display = 'none'; return; }
          results.style.display = 'block';
          results.innerHTML = '';
          data.products.forEach(function (p) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = p.name + ' - Rs. ' + p.sellingPrice + ' (Stock: ' + p.stockQty + ' ' + p.unit + ')';
            btn.onclick = function () {
              addItem({ type: 'product', refId: p._id, name: p.name, qty: 1, rate: p.sellingPrice, stock: p.stockQty, gstPercent: p.gstPercent });
              results.style.display = 'none'; search.value = ''; search.focus();
            };
            results.appendChild(btn);
          });
        }).catch(function () {});
    }, 250);
  });
  window.addService = function () {
    var sel = document.getElementById('serviceSelect');
    if (!sel.value) return;
    var opt = sel.options[sel.selectedIndex];
    addItem({ type: 'service', refId: sel.value, name: opt.dataset.name,
      qty: parseFloat(document.getElementById('serviceQty').value) || 1, rate: parseFloat(opt.dataset.rate) || 0 });
  };
  window.addCustom = function () {
    var name = document.getElementById('customName').value.trim();
    if (!name) { alert('Please enter a custom item name'); return; }
    addItem({ type: 'custom', name: name, qty: parseFloat(document.getElementById('customQty').value) || 1,
      rate: parseFloat(document.getElementById('customRate').value) || 0 });
    document.getElementById('customName').value = ''; document.getElementById('customRate').value = '';
  };
  ['discountType', 'discountValue'].forEach(function (id) {
    document.getElementById(id).addEventListener('input', render);
  });
  var mobile = document.getElementById('customerMobile');
  mobile.addEventListener('blur', function () {
    if (mobile.value.trim().length < 10) return;
    fetch('/admin/billing/search-customer?q=' + encodeURIComponent(mobile.value.trim()))
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (data.customers.length) {
          var c = data.customers[0];
          if (!document.getElementById('customerName').value) document.getElementById('customerName').value = c.name;
          document.getElementById('customerHint').textContent =
            'Existing customer: ' + c.name + (c.pendingBalance > 0 ? ' | Balance due: Rs. ' + c.pendingBalance : ' | No balance due');
        }
      }).catch(function () {});
  });
  document.getElementById('billForm').addEventListener('submit', function (e) {
    if (!items.length) { e.preventDefault(); alert('Please add at least one item to the bill first'); return; }
    render();
    document.getElementById('saveBtn').disabled = true;
    document.getElementById('saveBtn').textContent = 'Creating bill...';
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'F2') { e.preventDefault(); search.focus(); }
    if (e.key === 'F9') { e.preventDefault(); document.getElementById('billForm').requestSubmit(); }
  });
  render();
})();
