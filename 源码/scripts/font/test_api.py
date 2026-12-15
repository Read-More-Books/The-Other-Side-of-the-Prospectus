import pathops
print([n for n in dir(pathops) if not n.startswith('_')])
p=pathops.Path(); p.moveTo(0,0); p.lineTo(100,0); p.lineTo(100,100); p.close()
q=pathops.Path(); q.moveTo(50,50); q.lineTo(150,50); q.lineTo(150,150); q.close()
print('segments', list(p.segments))
try:
    r=pathops.op(p,q,pathops.PathOp.UNION)
    print('union segs', list(r.segments)[:20])
except Exception as e:
    print('op err',e)
try:
    s=pathops.simplify(p)
    print('simplify ok', len(list(s.segments)))
except Exception as e:
    print('simp err',e)
