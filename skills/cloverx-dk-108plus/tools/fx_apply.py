"""Run ONE effect of the CloverX FX pack, the same way its own apply.py does, from outside the pack.
  <pack python> -I tools/fx_apply.py <pack engine folder> <effect id> <params.json> <out.mp4>      (FX_CLIP etc. in the environment)

Why not call the pack's apply.py directly: on this machine the light effects (god_rays) stop with
"expected scalar type Float but found Double". Their helper builds a torch tensor from head positions that arrive as
numpy float64, so the sampling grid turns double. The pack is not ours to change, so the helper is wrapped here: the
two positions are passed on as plain Python floats, nothing else differs. Remove the wrap when the pack fixes it.
"""
import importlib, json, sys
from pathlib import Path

engine, eid, params, out = Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3]), Path(sys.argv[4])
sys.path[:0] = [str(engine / "engine"), str(engine / "effects")]

mod = importlib.import_module(eid)
try:
    import _light_util as light
    _radial = light.radial_blur

    def radial_blur(img, cx, cy, *a, **k):
        return _radial(img, float(cx), float(cy), *a, **k)

    light.radial_blur = radial_blur
    if getattr(mod, "radial_blur", None) is _radial:      # `from _light_util import *` copied the name into the effect
        mod.radial_blur = radial_blur
except ImportError:
    pass

P = json.loads(params.read_text(encoding="utf-8-sig"))
out.parent.mkdir(parents=True, exist_ok=True)
mod.run(P, out)
print("OK", out)
