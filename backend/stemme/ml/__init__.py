"""ML layer: the stem-separation model, wrapped behind StemSeparator.

`get_separator()` lazily builds and caches ONE model instance per process — the
expensive load happens on first use, then is reused for every job (docs/02 §6).
"""
from functools import lru_cache

from stemme.config import get_settings
from stemme.ml.separator import SeparationResult, StemSeparator

__all__ = ["StemSeparator", "SeparationResult", "get_separator"]


@lru_cache
def get_separator() -> StemSeparator:
    return StemSeparator(get_settings().separation_model)
