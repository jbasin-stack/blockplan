import unittest
from sensor import needs_water, percent


class Sensor(unittest.TestCase):
    def test_range(self):
        self.assertEqual(percent(2800), 0)
        self.assertEqual(percent(1200), 100)

    def test_out_of_range_is_clamped(self):
        self.assertEqual(percent(4095), 0)

    def test_one_bad_reading_is_ignored(self):
        self.assertFalse(needs_water([1500, 1510, 4095]))

    def test_dry_soil_alerts(self):
        self.assertTrue(needs_water([2600, 2610, 2590]))


if __name__ == "__main__":
    unittest.main()
