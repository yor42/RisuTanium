import sys, zipfile, hashlib
a=zipfile.ZipFile(sys.argv[1]).read('u/8/1.blk'); b=zipfile.ZipFile(sys.argv[2]).read('u/8/1.blk')
print(len(a),len(b))
i=0
while i<min(len(a),len(b)) and a[i]==b[i]: i+=1
print('first diff',i)
j=0
while j<min(len(a),len(b)) and a[-1-j]==b[-1-j]: j+=1
print('common suffix',j)
print(a[:60]); print(b[:60])
print(a[i-20:i+30]); print(b[i-20:i+30])
mid_a=a[i:len(a)-j]; mid_b=b[i:len(b)-j]
print(mid_a[:80], mid_b[:80])
