"""Resposta sequencial (anti-bloqueio): modos fixed / random / parallel."""
import random

import pytest

from server import sequential as sq


def test_off_by_default_means_no_queue():
    assert sq.plan({}) == (False, "parallel")


def test_enabled_defaults_to_fixed_2s():
    s = {"ai_sequential_enabled": True}
    assert sq.plan(s) == (True, "fixed")
    assert sq.delay(s, "fixed") == 2.0


def test_parallel_mode_disables_queue_even_if_enabled():
    assert sq.plan({"ai_sequential_enabled": True, "ai_sequential_mode": "parallel"}) == (False, "parallel")


def test_invalid_mode_falls_back_to_fixed():
    assert sq.plan({"ai_sequential_enabled": True, "ai_sequential_mode": "zzz"}) == (True, "fixed")


def test_random_range_and_inverted_bounds():
    for lo, hi in ((3, 8), (8, 3)):
        s = {"ai_sequential_delay_min": lo, "ai_sequential_delay_max": hi}
        for _ in range(200):
            assert 3 <= sq.delay(s, "random") <= 8


def test_random_degenerate_is_fixed_and_rng_injected():
    assert sq.delay({"ai_sequential_delay_min": 4, "ai_sequential_delay_max": 4}, "random") == 4.0
    s = {"ai_sequential_delay_min": 1, "ai_sequential_delay_max": 2}
    assert sq.delay(s, "random", rng=random.Random(7)) == random.Random(7).uniform(1, 2)


def test_fixed_zero_allowed_and_garbage_ignored():
    assert sq.delay({"ai_sequential_delay": 0}, "fixed") == 0.0
    assert sq.delay({"ai_sequential_delay": "x"}, "fixed") == 2.0
    assert sq.delay({"ai_sequential_delay": -5}, "fixed") == 0.0


def test_clean_validates_api_values():
    assert sq.clean("ai_sequential_enabled", True) is True
    with pytest.raises(ValueError):
        sq.clean("ai_sequential_enabled", "yes")
    with pytest.raises(ValueError):
        sq.clean("ai_sequential_mode", "nope")
    assert sq.clean("ai_sequential_delay_max", "7.5") == 7.5
    assert sq.clean("ai_sequential_delay", -1) == 0.0
    assert sq.clean("ai_sequential_delay", 99999) == 3600.0
    with pytest.raises(ValueError):
        sq.clean("ai_sequential_delay", "abc")
