"""Create a reproducible unpacked-extension ZIP; no test, browser or local history files."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import argparse, hashlib, json

parser=argparse.ArgumentParser()
parser.add_argument('--root',type=Path,default=Path(__file__).resolve().parents[1])
parser.add_argument('--out',type=Path,required=True)
args=parser.parse_args()
extension=args.root/'extension'
version=json.loads((extension/'manifest.json').read_text())['version']
prefix=f'Elaina-Chrome-{version}'
allowed={'manifest.json','core.js','content.js','worker.js','popup.html','popup.css','popup.js',
         'README.md','PRIVACY.md','ASSET_SOURCES.md','DEVELOPMENT.md'}
files=[]
for path in sorted(extension.rglob('*')):
    if path.is_symlink(): raise ValueError(f'Symlink is not allowed: {path.name}')
    if not path.is_file(): continue
    relative=path.relative_to(extension)
    if relative.parts[0] in {'assets','icons'} or relative.as_posix() in allowed: files.append((path,relative.as_posix()))
    else: raise ValueError(f'Unexpected installer file: {relative}')
assert {name for _,name in files if '/' not in name}==allowed
args.out.mkdir(parents=True,exist_ok=True)
archive=args.out/f'{prefix}.zip'
manifest=[]
with ZipFile(archive,'w',compression=ZIP_DEFLATED,compresslevel=9) as bundle:
    for path,name in files:
        data=path.read_bytes()
        info=ZipInfo(f'{prefix}/{name}',date_time=(2026,1,1,0,0,0));info.external_attr=0o100644<<16
        info.compress_type=ZIP_DEFLATED;bundle.writestr(info,data)
        manifest.append({'file':name,'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()})
with ZipFile(archive) as bundle:
    assert bundle.testzip() is None
    for entry in manifest:
        assert hashlib.sha256(bundle.read(f"{prefix}/{entry['file']}")).hexdigest()==entry['sha256']
digest=hashlib.sha256(archive.read_bytes()).hexdigest()
(args.out/'SHA256SUMS').write_text(f'{digest}  {archive.name}\n')
(args.out/'FILES.json').write_text(json.dumps({'version':version,'files':manifest,'zip_sha256':digest},indent=2)+'\n')
print(json.dumps({'archive':str(archive),'bytes':archive.stat().st_size,'files':len(manifest),'sha256':digest}))
