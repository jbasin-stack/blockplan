"""Sleeps between readings so the battery lasts."""

READ_EVERY_MIN = 30
AWAKE_SECONDS = 4
AWAKE_MA = 80
ASLEEP_MA = 0.02


def average_ma():
    cycle = READ_EVERY_MIN * 60
    awake = AWAKE_SECONDS / cycle
    return AWAKE_MA * awake + ASLEEP_MA * (1 - awake)


def months(battery_mah=2000):
    return battery_mah / average_ma() / 24 / 30
