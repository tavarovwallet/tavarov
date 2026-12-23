/* Settings: show only the fields of the chosen way to connect. */
document.addEventListener('DOMContentLoaded', function () {
  var mode = document.getElementById('MODE');
  if (!mode) { return; }
  function show(id, on) {
    var field = document.getElementById(id);
    var row = field && field.closest('.form-group');
    if (row) { row.style.display = on ? '' : 'none'; }
  }
  function update() {
    var key = mode.value === 'key';
    show('KEY', key);
    show('SECRET', key);
    show('EVM', !key);
  }
  mode.addEventListener('change', update);
  update();
});
