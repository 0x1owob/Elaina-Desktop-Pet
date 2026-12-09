"""Check local package structure, copied asset integrity and current dialogue coverage."""
from pathlib import Path
import argparse, hashlib, json, re, subprocess

parser=argparse.ArgumentParser()
parser.add_argument('--root',type=Path,default=Path(__file__).resolve().parents[1])
parser.add_argument('--source',type=Path,required=True,help='Approved app/Assets directory')
parser.add_argument('--node',default='node')
parser.add_argument('--out',type=Path)
args=parser.parse_args()
extension=args.root/'extension';assets=extension/'assets'
m=json.loads((extension/'manifest.json').read_text())
assert m['manifest_version']==3
assert set(m['permissions'])=={'activeTab','scripting','storage'}
for forbidden in ['host_permissions','optional_host_permissions','content_scripts','externally_connectable','update_url']:
    assert forbidden not in m
assert m['content_security_policy']['extension_pages']=="script-src 'self'; object-src 'none'"
for name in ['core.js','content.js','worker.js','popup.js']:
    subprocess.run([args.node,'--check',str(extension/name)],check=True)
for path in extension.rglob('*'):
    assert not path.is_symlink()
    if path.suffix in {'.js','.json','.html','.md','.css'}:
        text=path.read_text()
        for private in ['/Users/','Elaina Studio','PO驗收','management/','__MACOSX']:
            assert private not in text, (path.name,private)
meta=json.loads((assets/'assets.json').read_text())
life=json.loads((assets/'life-animation.json').read_text())
expected={'idle.png',*[f'walk_{i}.png' for i in range(4)],*[f'broom_{i}.png' for i in range(4)],
          *[f['file'] for g in life.values() for f in g['frames']]}
assert len(expected)==31 and expected==set(meta['images'])
names=sorted(expected)+['life-animation.json','broom-animation.json','dialogues.json','Fonts/Cubic_11.ttf','Fonts/OFL.txt','Fonts/SOURCE.json']
for name in names: assert (assets/name).read_bytes()==(args.source/name).read_bytes(), name
font=json.loads((assets/'Fonts/SOURCE.json').read_text())
for name,record in font['files'].items():
    assert hashlib.sha256((assets/'Fonts'/name).read_bytes()).hexdigest()==record['sha256']
for name,record in meta['images'].items():
    assert record['file']==f'assets/{name}' and (assets/name).is_file()
    assert record['hitPolygons']
    for polygon in record['hitPolygons']:
        assert all(0<=x<=record['width'] and 0<=y<=record['height'] for x,y in polygon)
for group in life.values():
    assert all(0<=frame['anchor'][0]<=group['frameWidth'] and 0<=frame['anchor'][1]<=group['frameHeight'] for frame in group['frames'])
html=(extension/'popup.html').read_text()
assert not re.search(r'<script[^>]*>(?!\s*</script>)[\s\S]+?</script>',html)
assert not re.search(r'\son\w+\s*=',html)
assert set(re.findall(r'<script[^>]+src="([^"]+)"',html))=={'core.js','popup.js'}
result={'manifest':'MV3; activeTab/scripting/storage only','syntax':'4 JS files passed','source_equal':len(names),
        'pngs':len(expected),'font_hashes':'matched fixed source','hit_rectangles':sum(len(x['hitPolygons']) for x in meta['images'].values()),
        'private_markers':'none in extension text','remote_scripts':False,'note':'Static checks do not prove complete security or hardware compatibility.'}
if args.out:args.out.write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps(result))
