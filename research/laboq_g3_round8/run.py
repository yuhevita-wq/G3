"""Execute unchanged round-5 base generator, replacing only the downstream evaluator."""
from pathlib import Path
root=Path.cwd()
source=(root/"research/laboq_g3_round5/run.py").read_text()
old='subprocess.run([sys.executable,str(p)],check=True)'
new='''# The generated base models, data adapter, and ticket option generator remain unchanged.
hook = "    results={};ledger=[];diagnostics=[];portfolio=[];reg_models={};portfolio_candidates=defaultdict(list)"
insertion = """    sys.path.insert(0,str(Path.cwd()/"research/laboq_g3_round8"))
    import reliability
    reliability.run(races,idx,allmaps,option,src,models,accuracy)
    return
"""
replace(p,hook,insertion+hook)
subprocess.run([sys.executable,"-m","py_compile",str(p)],check=True)
shutil.copy2(p,h.OUT/"generated_round8_train.py")
subprocess.run([sys.executable,str(p)],check=True)'''
assert source.count(old)==1
exec(compile(source.replace(old,new),str(root/"research/laboq_g3_round5/run.py"),"exec"),{"__name__":"__main__","__file__":str(root/"research/laboq_g3_round5/run.py")})
