import ast, hashlib, pathlib, zipfile
p=pathlib.Path('/app/research105')
a=pathlib.Path('/tmp/research105.zip')
assert hashlib.sha256(a.read_bytes()).hexdigest()=='994834fa8644272822b515d27388093876f8920cd112decf220733d6093ff1a2'
with zipfile.ZipFile(a) as z:
    z.extractall(p)
(p/'__init__.py').touch()
names={f.stem for f in p.glob('*.py') if not f.name.startswith('test_')}
for f in p.glob('*.py'):
    if f.name.startswith('test_'):continue
    source=f.read_text()
    import re
    source=re.sub(r'(?m)^(\s*)from ([a-zA-Z_][a-zA-Z_0-9]*) import ',lambda m:m[1]+'from .'+m[2]+' import ' if m[2] in names else m[0],source)
    ast.parse(source)
    f.write_text(source)
