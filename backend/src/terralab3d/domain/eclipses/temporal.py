"""Primitives temporals compartides pels esdeveniments astronòmics."""

import math
import threading
from collections.abc import Callable

class EventSearchCancelled(RuntimeError):
    """Expected cancellation state; callers should not log it as a failure."""


def _coarse_times(start: float, end: float, step: float) -> list[float]:
    if step <= 0.0:
        raise ValueError("Coarse step must be positive")
    count = max(1, math.ceil((end - start) / step))
    return [start + (end - start) * index / count for index in range(count + 1)]


def _refine_root(
    equation: Callable[[float], float],
    low: float,
    high: float,
    temporal_tolerance: float,
    angular_tolerance: float,
    cancel: threading.Event | None,
) -> float:
    low_value = equation(low)
    high_value = equation(high)
    if low_value == 0.0:
        return low
    if high_value == 0.0:
        return high
    if low_value * high_value > 0.0:
        raise ValueError("Root refinement requires a bracket")
    for _ in range(96):
        _check_cancel(cancel)
        middle = (low + high) * 0.5
        value = equation(middle)
        if abs(value) <= angular_tolerance or high - low <= temporal_tolerance:
            return middle
        if low_value * value <= 0.0:
            high = middle
            high_value = value
        else:
            low = middle
            low_value = value
    return (low + high) * 0.5


def _refine_minimum(
    objective: Callable[[float], float],
    low: float,
    high: float,
    temporal_tolerance: float,
    cancel: threading.Event | None,
) -> float:
    if high <= low:
        return low
    inverse_phi = (math.sqrt(5.0) - 1.0) * 0.5
    first = high - (high - low) * inverse_phi
    second = low + (high - low) * inverse_phi
    first_value = objective(first)
    second_value = objective(second)
    while high - low > temporal_tolerance:
        _check_cancel(cancel)
        if first_value <= second_value:
            high, second, second_value = second, first, first_value
            first = high - (high - low) * inverse_phi
            first_value = objective(first)
        else:
            low, first, first_value = first, second, second_value
            second = low + (high - low) * inverse_phi
            second_value = objective(second)
    return (low + high) * 0.5


def _check_cancel(cancel: threading.Event | None) -> None:
    if cancel is not None and cancel.is_set():
        raise EventSearchCancelled()


def sampled_extrema(
    objective: Callable[[float], float],
    times: list[float],
    tolerance: float,
    cancel: threading.Event | None,
) -> list[float]:
    """Refina mínims interiors; no confon un extrem de l'interval amb un mínim."""
    _check_cancel(cancel)
    values = []
    for instant in times:
        _check_cancel(cancel)
        values.append(objective(instant))
    result = []
    for i in range(1, len(times) - 1):
        a, b, c = values[i - 1 : i + 2]
        if (b < a and b <= c) or (b <= a and b < c):
            t = _refine_minimum(objective, times[i - 1], times[i + 1], tolerance, cancel)
            if not result or t - result[-1] > tolerance * 2:
                result.append(t)
    return result


def angular_crossings(
    angle: Callable[[float], float],
    times: list[float],
    target_deg: float,
    tolerance: float,
    cancel: threading.Event | None,
) -> list[float]:
    """Troba creuaments de longitud sense confondre el salt de ±180° amb una arrel."""
    def difference(instant: float) -> float:
        _check_cancel(cancel)
        return (angle(instant) - target_deg + 180.0) % 360.0 - 180.0

    result = []
    previous = difference(times[0])
    for low, high in zip(times, times[1:]):
        following = difference(high)
        if previous == 0:
            result.append(low)
        elif previous * following < 0 and abs(previous - following) < 180:
            result.append(_refine_root(difference, low, high, tolerance, 1e-10, cancel))
        previous = following
    if previous == 0:
        result.append(times[-1])
    return result
