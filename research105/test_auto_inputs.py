import unittest
from .auto_inputs import prepare,ARCHIVE_START,DataUnavailable,inputs
from .state_api import Query
class AutoInputs(unittest.TestCase):
    def test_archive(self):
        for z in ('piura','veintiseis-de-octubre'):
            x=prepare(z,'archive',ARCHIVE_START)
            self.assertEqual(len(x['scenarios']),2)
            self.assertFalse(x['initial_surface_observed'])
            self.assertEqual(x['mode'],'archive')
            for s in x['scenarios']:
                q=Query.model_validate(s['request'])
                self.assertEqual(len(q.initial.antecedent_rain_mm_per_30min),48)
                self.assertEqual(len(q.rain_mm_per_30min),12)
                self.assertEqual(q.initial.soil.theta_m3_m3,x['soil_theta_m3_m3'])
                self.assertEqual(q.initial.soil.provenance,'scenario_assumption')
            self.assertEqual([s['seed_mm'] for s in x['scenarios']],[0.,20.])
    def test_missing_live(self):
        def no(*args):raise DataUnavailable('no data')
        with self.assertRaises(DataUnavailable):prepare('piura','live',ARCHIVE_START,no)
    def test_invalid_moisture(self):
        def bad(*args):return {'theta_m3_m3':.9,'antecedent_mm':[0.]*48,'forecast_mm':[1.]*12}
        with self.assertRaises(DataUnavailable):prepare('piura','live',ARCHIVE_START,bad)
    def test_no_manual_live(self):
        def good(*args):return {'theta_m3_m3':.24,'antecedent_mm':[.2]*48,'forecast_mm':[1.]*12,'provider':'test fixture'}
        x=prepare('piura','live',ARCHIVE_START,good)
        self.assertAlmostEqual(x['rain_mm'],12)
        self.assertAlmostEqual(x['antecedent_mm'],9.6)
        self.assertEqual(x['soil_theta_m3_m3'],.24)
if __name__=='__main__':unittest.main()
