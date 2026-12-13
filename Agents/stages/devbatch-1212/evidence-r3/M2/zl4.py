import sys, zipfile, hashlib
z=zipfile.ZipFile(sys.argv[1])
for i in z.infolist(): print(i.filename,i.file_size)
