import sys, zipfile, hashlib
for p in sys.argv[1:]:
    z = zipfile.ZipFile(p)
    print("==", p, len(z.infolist()))
    for i in z.infolist():
        if i.file_size > 1000000 or i.filename.startswith(("s/","m"))  and i.file_size>0 and False:
            h = hashlib.sha256(z.read(i)).hexdigest()
            print(i.filename, i.file_size, i.compress_size, i.compress_type, h[:16])
