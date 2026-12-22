"""PrestaShop и OpenCart: обновить общую логику в модуле, собрать архивы и положить на сайт.
python3 shops/build.py  (из корня репозитория)"""
import re, shutil, subprocess, sys, zipfile, hashlib
from pathlib import Path
R = Path(__file__).resolve().parent; SITE = R.parent/'site'; PS = R/'prestashop/tavarovpay'
core = (R/'core/tavarov_pay_core.php').read_text()
(PS/'tavarov_pay_core.php').write_text(core.replace(' */\n', " */\nif (!defined('_PS_VERSION_')) {\n    exit;\n}\n", 1))
shutil.copy(R/'core/checkout.js', PS/'views/js/checkout.js')
out = SITE/'downloads/tavarovpay-prestashop.zip'
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
    for f in sorted(PS.rglob('*')):
        if f.is_file():
            i = zipfile.ZipInfo('tavarovpay/'+f.relative_to(PS).as_posix(), (2026, 1, 1, 0, 0, 0)); i.compress_type = zipfile.ZIP_DEFLATED; i.external_attr = 0o644 << 16
            z.writestr(i, f.read_bytes())
subprocess.run([sys.executable, str(R/'opencart/build.py')], check=True)
for n in ('tavarov_pay.ocmod.zip', 'tavarov_pay_oc3.ocmod.zip'): shutil.copy(R/'opencart/dist'/n, SITE/'downloads'/n)
for n in ('tavarovpay-prestashop.zip', 'tavarov_pay.ocmod.zip', 'tavarov_pay_oc3.ocmod.zip'):
    print(n, hashlib.sha256((SITE/'downloads'/n).read_bytes()).hexdigest()[:16])
