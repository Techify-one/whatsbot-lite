"""Resposta sequencial (anti-bloqueio): regra pura de modo e espera.

Quando LIGADA, a IA só responde a UM contato por vez (trava global) e espera um
tempo antes de cada resposta — reduz o risco de bloqueio do WhatsApp por envios em
paralelo. Três modos:

* ``fixed``    — espera ``ai_sequential_delay`` s (padrão, 2s);
* ``random``   — sorteia entre ``ai_sequential_delay_min`` e ``_max`` s;
* ``parallel`` — sem fila: contatos diferentes respondem ao mesmo tempo.
"""
from __future__ import annotations

import random

MODES = ("fixed", "random", "parallel")


def _num(v, default: float) -> float:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return default
    return f if f == f and abs(f) != float("inf") else default


def plan(settings) -> tuple[bool, str]:
    """``(serializar?, modo)``. Desligado ou ``parallel`` → sem fila."""
    if not settings.get("ai_sequential_enabled", False):
        return False, "parallel"
    mode = settings.get("ai_sequential_mode", "fixed")
    if mode not in MODES:
        mode = "fixed"
    if mode == "parallel":
        return False, "parallel"
    return True, mode


def delay(settings, mode: str, rng=random) -> float:
    """Segundos de espera antes da resposta (nunca negativo)."""
    if mode == "random":
        lo = max(0.0, _num(settings.get("ai_sequential_delay_min", 2.0), 2.0))
        hi = max(0.0, _num(settings.get("ai_sequential_delay_max", 5.0), 5.0))
        if hi < lo:
            lo, hi = hi, lo
        return rng.uniform(lo, hi) if hi > lo else lo
    return max(0.0, _num(settings.get("ai_sequential_delay", 2.0), 2.0))


def clean(key: str, value):
    """Valida/normaliza um valor vindo da API de configuração."""
    if key == "ai_sequential_enabled":
        if not isinstance(value, bool):
            raise ValueError("Resposta sequencial deve ser verdadeiro ou falso.")
        return value
    if key == "ai_sequential_mode":
        if value not in MODES:
            raise ValueError("Modo de resposta sequencial inválido.")
        return value
    f = _num(value, float("nan"))
    if f != f:
        raise ValueError("Tempo da resposta sequencial inválido.")
    return min(max(f, 0.0), 3600.0)
