"""Reuse audited historical input pipeline only. Do not train round 5 models."""
from pathlib import Path
root=Path.cwd()
source=(root/"research/laboq_g3_round5/run.py").read_text()
old='subprocess.run([sys.executable,str(p)],check=True)'
new='''hook = "    phases=np.array([phase(r[\\\"date\\\"]) for r in races]); counts=Counter(phases)"
insertion = """    sys.path.insert(0,str(Path.cwd()/"research/laboq_g3_simple_restart"))
    import discover
    discover.run(races)
    return
"""
replace(p,hook,insertion+hook)
subprocess.run([sys.executable,"-m","py_compile",str(p)],check=True)
shutil.copy2(p,h.OUT/"generated_simple_train.py")
subprocess.run([sys.executable,str(p)],check=True)'''
assert source.count(old)==1
exec(compile(source.replace(old,new),str(root/"research/laboq_g3_round5/run.py"),"exec"),{"__name__":"__main__","__file__":str(root/"research/laboq_g3_round5/run.py")})
