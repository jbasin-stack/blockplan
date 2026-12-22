"""Reads the soil sensor and decides when a plant is dry."""

DRY = 2800   # raw reading in dry air
WET = 1200   # raw reading in water


def percent(raw):
    """Turn a raw reading into 0 (dry) to 100 (wet)."""
    p = (DRY - raw) * 100 / (DRY - WET)
    return max(0, min(100, round(p)))


def median(readings):
    """One bad reading should not trigger an alert."""
    s = sorted(readings)
    return s[len(s) // 2]


def needs_water(readings, limit=30):
    return percent(median(readings)) < limit
