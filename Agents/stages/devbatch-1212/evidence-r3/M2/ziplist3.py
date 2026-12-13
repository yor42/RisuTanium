import sys, zipfile, hashlib
for p in sys.argv[1:]:
    a=zipfile.ZipFile(p).read('u/8/1.blk')
    i=a.find(b'[big-unit message]')
    t=a[i:i+18350080]
    print(p, i, len(t), hashlib.sha256(t).hexdigest(), t[-30:], a[i+18350080:i+18350080+10])
