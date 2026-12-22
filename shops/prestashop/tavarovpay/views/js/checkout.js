/* Show only the networks that have the chosen coin. The server refuses a wrong pair anyway. */
(function () {
  function sync(coin) {
    var box = coin.closest('[data-tavarov-choices]');
    if (!box) { return; }
    var net = box.querySelector('select[name=tavarov_pay_network]');
    var allowed = JSON.parse(box.getAttribute('data-tavarov-choices'))[coin.value] || [];
    Array.prototype.forEach.call(net.options, function (o) {
      o.hidden = o.disabled = allowed.indexOf(o.value) < 0;
    });
    if (allowed.indexOf(net.value) < 0) { net.value = allowed[0]; }
  }
  document.addEventListener('change', function (e) {
    if (e.target && e.target.name === 'tavarov_pay_coin') { sync(e.target); }
  });
  function all() {
    Array.prototype.forEach.call(document.querySelectorAll('select[name=tavarov_pay_coin]'), sync);
  }
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', all); } else { all(); }
})();
