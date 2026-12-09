from pathlib import Path
from PIL import Image
import argparse, json, hashlib, shutil

parser=argparse.ArgumentParser(description='Copy approved native assets without changing PNG pixels and rebuild Chrome hit metadata.')
parser.add_argument('source',type=Path,help='Existing app/Assets directory')
parser.add_argument('--root',type=Path,default=Path(__file__).resolve().parents[1],help='Project root containing extension/')
parser.add_argument('--audit',type=Path,help='Optional local copy audit JSON')
args=parser.parse_args()
SOURCE=args.source.resolve()
WORK=args.root.resolve()
DEST=WORK/'extension/assets'
DEST.mkdir(parents=True,exist_ok=True)
life=json.loads((SOURCE/'life-animation.json').read_text())
files=['idle.png']+[f'walk_{i}.png' for i in range(4)]+[f'broom_{i}.png' for i in range(4)]+[f['file'] for g in life.values() for f in g['frames']]
assert len(files)==31 and len(set(files))==31
metadata={'images':{},'animations':{'idle':['idle.png'],'walk':[f'walk_{i}.png' for i in range(4)],'broom':[f'broom_{i}.png' for i in range(4)]}}
audit={}
for name in files:
    data=(SOURCE/name).read_bytes()
    (DEST/name).write_bytes(data)
    with Image.open(SOURCE/name) as original:
        image=original.convert('RGBA')
        alpha=image.getchannel('A')
        box=alpha.point(lambda a:255 if a>20 else 0).getbbox()
        assert box
        width,height=image.size
        scale=min(1,160/max(width,height))
        sw,sh=max(1,round(width*scale)),max(1,round(height*scale))
        # A small union of rectangles represents the clickable painted region;
        # source PNGs are copied byte-for-byte, not resized or retouched.
        mask=alpha.resize((sw,sh),Image.Resampling.NEAREST)
        values=list(mask.get_flattened_data())
        active={}; rectangles=[]
        for y in range(sh+1):
            runs=[]
            if y<sh:
                start=None
                for x in range(sw+1):
                    filled=x<sw and values[y*sw+x]>20
                    if filled and start is None:start=x
                    if not filled and start is not None:runs.append((start,x));start=None
            next_active={}
            for run in runs:
                next_active[run]=active.pop(run,(y,y+1))
                next_active[run]=(next_active[run][0],y+1)
            for (left,right),(top,bottom) in active.items():rectangles.append((left,top,right,bottom))
            active=next_active
        polygons=[]
        for left,top,right,bottom in rectangles:
            l,t,r,b=left*width/sw,top*height/sh,right*width/sw,bottom*height/sh
            polygons.append([[round(l,3),round(t,3)],[round(r,3),round(t,3)],[round(r,3),round(b,3)],[round(l,3),round(b,3)]])
        metadata['images'][name]={'file':'assets/'+name,'width':width,'height':height,'alphaBounds':{'x':box[0],'y':box[1],'width':box[2]-box[0],'height':box[3]-box[1]},'hitPolygons':polygons}
        audit[name]={'sha256':hashlib.sha256(data).hexdigest(),'width':width,'height':height,'hit_rectangles':len(polygons)}
for name in ['dialogues.json','life-animation.json','broom-animation.json','Fonts/Cubic_11.ttf','Fonts/OFL.txt','Fonts/SOURCE.json']:
    (DEST/name).parent.mkdir(parents=True,exist_ok=True)
    shutil.copyfile(SOURCE/name,DEST/name)
    audit[name]={'sha256':hashlib.sha256((DEST/name).read_bytes()).hexdigest()}
(DEST/'assets.json').write_text(json.dumps(metadata,separators=(',',':'),ensure_ascii=False)+'\n')
# Extract existing icon sizes from the native icon container, without redrawing.
icons=WORK/'extension/icons';icons.mkdir(exist_ok=True)
with Image.open(SOURCE/'Elaina.icns') as icon:
    for size,key in [(32,(16,16,2)),(128,(128,128,1))]:
        existing=icon.icns.getimage(key)
        assert existing.size==(size,size)
        existing.save(icons/f'icon-{size}.png')
if args.audit:
    args.audit.write_text(json.dumps({'source_pngs_unchanged':31,'copied_files':audit,'metadata_bytes':(DEST/'assets.json').stat().st_size,'icon_source':'Existing app icon ICNS entries; PNG container export only'},indent=2)+'\n')
print(json.dumps({'pngs':len(files),'metadata_bytes':(DEST/'assets.json').stat().st_size,'rectangles':sum(len(x['hitPolygons']) for x in metadata['images'].values()),'icons':2}))
