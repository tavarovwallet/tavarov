"""Build download metadata with --write, or verify local/live artifacts."""
import argparse
import io
import json
import re
import time
import subprocess
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

site = Path('site')
plugin = Path('woocommerce/tavarov-pay')
apk = json.loads((site/'apk.json').read_text())
version = re.search(r'(?m)^\s*\*\s*Version:\s*([\d.]+)', (plugin/'tavarov-pay.php').read_text())[1]
files = {f.relative_to(plugin.parent).as_posix(): f.read_bytes() for f in plugin.rglob('*')
         if f.is_file() and f.suffix in ('.js','.txt','.svg','.php')}
archive = site/'downloads/tavarov-pay.zip'
label = apk['version']+' · '+apk['size']
cta = 'Download '+version+' (.zip)'


download = 'downloads/tavarov-pay.zip?v=' + version

def build():
    for page in (site/'woocommerce.html',site/'en/woocommerce.html'):
        page.write_text(re.sub(r'downloads/tavarov-pay\.zip(?:\?v=[\d.]+)?', download, page.read_text()))
    for path in (site/'wallet.html',site/'translations.js'):
        text = re.sub(r'\b\d+\.\d+\.\d+ · [\d.]+ MB', label, path.read_text())
        text = re.sub(r'(?<=SHA-256<br>)[a-f0-9]{64}', apk['sha256'], text)
        path.write_text(text)
    page = site/'en/woocommerce.html'
    page.write_text(re.sub(r'Download [\d.]+ \(\.zip\)', cta, page.read_text()))
    with ZipFile(archive,'w') as z:
        for key,data in sorted(files.items()):
            z.writestr(ZipInfo(key), data, compress_type=ZIP_DEFLATED)


def check(read):
    wallet = read('wallet.html').decode()
    if label not in wallet or apk['sha256'] not in wallet:
        raise ValueError('Wallet page disagrees with apk.json')
    labels = re.findall(r'\b\d+\.\d+\.\d+ · [\d.]+ MB', read('translations.js').decode())
    if set(labels) != {label}:
        raise ValueError('Translated APK metadata differs')
    if cta not in read('en/woocommerce.html').decode() or 'Stable tag: '+version not in (plugin/'readme.txt').read_text():
        raise ValueError('WooCommerce version differs')
    for page in ('woocommerce.html','en/woocommerce.html'):
        if '/'+download+'"' not in read(page).decode():
            raise ValueError('Outdated download link in '+page)
    with ZipFile(io.BytesIO(read(download))) as z:
        if sorted(z.namelist()) != sorted(files) or any(z.read(k)!=v for k,v in files.items()):
            raise ValueError('WooCommerce file mismatch')
    print('Verified', apk['version'], version, len(files), 'plugin files')


def fetch(name):
    url = 'https://tavarov.com/'+name.removesuffix('.html')
    return subprocess.check_output(['curl','-fsSL','--max-time','25',url])


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--write',action='store_true')
    parser.add_argument('--live',action='store_true')
    args = parser.parse_args()
    if args.write:
        build()
    check(lambda name:(site/name.split('?')[0]).read_bytes())
    if args.live:
        for retry in range(4):
            try:
                check(fetch)
                break
            except Exception:
                if retry == 3:
                    raise
                time.sleep(15)
