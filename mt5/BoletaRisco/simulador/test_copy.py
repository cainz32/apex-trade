import unittest
from dataclasses import replace
from model import Follower, VirtualBroker, Row, Snapshot, Spec, floor_lots


class CopierTests(unittest.TestCase):
    def setUp(self):
        self.f = Follower(VirtualBroker('A', 2001), 50)
        self.now = 100000
        self.send([])
        self.f.paused = False

    def wire(self, rows, **kw):
        values = dict(group='GRUPO01', server='SERVIDOR_VIRTUAL', login=1001, stamp=self.now, ready=True, rows=rows)
        values.update(kw)
        return Snapshot(**values).dumps()

    def send(self, rows, **kw):
        self.f.cycle(self.wire(rows, **kw), self.now)

    def test_baseline_does_not_copy_old_positions(self):
        f = Follower(VirtualBroker('B', 2002), 25, paused=False)
        f.cycle(self.wire([Row(1)]), self.now)
        f.cycle(self.wire([Row(1)]), self.now)
        self.assertEqual(f.broker.sent, 0)

    def test_independent_risk(self):
        self.send([Row(1)])
        g = Follower(VirtualBroker('B', 2002), 25)
        g.cycle(self.wire([]), self.now)
        g.paused = False
        g.cycle(self.wire([Row(1)]), self.now)
        self.assertAlmostEqual(self.f.broker.items[1].volume, .1)
        self.assertAlmostEqual(g.broker.items[1].volume, .05)

    def test_repeated_snapshots_never_duplicate(self):
        for _ in range(100):
            self.send([Row(1)])
        self.assertEqual(self.f.broker.sent, 1)
        self.assertAlmostEqual(self.f.broker.items[1].volume, .1)

    def test_be_and_tp_preserve_volume(self):
        self.send([Row(1)])
        self.send([replace(Row(1), sl=1.1, tp=1.12)])
        self.assertEqual(self.f.broker.items[1].sl, 1.1)
        self.assertEqual(self.f.broker.items[1].volume, .1)

    def test_partial_then_complete_close(self):
        self.send([Row(1)])
        self.send([replace(Row(1), volume=.05)])
        self.assertAlmostEqual(self.f.broker.items[1].volume, .05)
        self.send([])
        self.assertFalse(self.f.broker.items)

    def test_local_sl_exit_is_not_reopened(self):
        self.send([Row(1)])
        self.f.broker.close(1)
        for _ in range(5):
            self.send([Row(1)])
        self.assertEqual(self.f.broker.sent, 1)
        self.assertNotIn(1, self.f.broker.items)

    def test_pending_create_modify_cancel(self):
        r = Row(1, type=2, entry=1.099, sl=1.094, tp=1.109)
        self.send([r])
        self.send([replace(r, entry=1.098, sl=1.093, time_type=2, expiration=200000)])
        self.assertEqual(self.f.broker.items[1].entry, 1.098)
        self.assertEqual(self.f.broker.items[1].expiration, 200000)
        self.send([])
        self.assertFalse(self.f.broker.items)

    def test_late_pending_fill_not_chased(self):
        r = Row(1, type=2, entry=1.099, sl=1.094, tp=1.109)
        self.send([r])
        self.send([replace(r, type=0)])
        self.send([replace(r, type=0)])
        self.assertEqual(self.f.broker.sent, 1)
        self.assertFalse(self.f.broker.items)

    def test_matching_pending_fill_keeps_same_position(self):
        r = Row(1, type=2, entry=1.099, sl=1.094, tp=1.109)
        self.send([r])
        self.f.broker.fill(1)
        self.send([replace(r, type=0)])
        self.assertEqual(self.f.broker.sent, 1)
        self.assertEqual(self.f.broker.items[1].type, 0)

    def test_pause_keeps_exits_but_no_late_entry(self):
        self.send([Row(1)])
        self.f.paused = True
        self.send([Row(1), Row(2)])
        self.f.paused = False
        self.send([Row(1), Row(2)])
        self.assertEqual(self.f.broker.sent, 1)
        self.f.paused = True
        self.send([])
        self.assertFalse(self.f.broker.items)

    def test_leader_paused_blocks_new_entries(self):
        self.send([Row(1)], ready=False)
        self.send([Row(1)], ready=True)
        self.assertEqual(self.f.broker.sent, 0)

    def test_stale_empty_snapshot_does_not_close(self):
        self.send([Row(1)])
        self.send([], stamp=self.now-11)
        self.assertIn(1, self.f.broker.items)

    def test_future_snapshot_does_not_open(self):
        self.send([Row(1)], stamp=self.now+3)
        self.assertEqual(self.f.broker.sent, 0)

    def test_other_identity_ignored(self):
        for identity in ({'group': 'OTHER'}, {'login': 9999}, {'server': 'OUTRO'}):
            self.send([Row(1)], **identity)
        self.assertEqual(self.f.broker.sent, 0)

    def test_truncated_corrupt_and_duplicate_snapshots_no_action(self):
        self.send([Row(1)])
        for bad in (self.wire([]).split('END')[0], 'invalid', self.wire([Row(2), Row(2)]), self.wire([replace(Row(3), volume=float('nan'))])):
            self.f.cycle(bad, self.now)
        self.assertIn(1, self.f.broker.items)
        self.assertEqual(self.f.broker.sent, 1)

    def test_symbol_mapping_explicit_only(self):
        self.send([replace(Row(1), symbol='EURUSD.a')])
        self.assertEqual(self.f.broker.sent, 0)
        self.f.mapping['EURUSD.a'] = 'EURUSD'
        self.send([replace(Row(2), symbol='EURUSD.a')])
        self.assertEqual(self.f.broker.items[2].symbol, 'EURUSD')

    def test_min_lot_does_not_exceed_budget(self):
        self.f.risk = .1
        self.send([Row(1)])
        self.assertEqual(self.f.broker.sent, 0)

    def test_missing_sl_blocks_initial_entry(self):
        self.send([replace(Row(1), sl=0)])
        self.assertEqual(self.f.broker.sent, 0)

    def test_stop_removal_not_propagated(self):
        self.send([Row(1)])
        self.send([replace(Row(1), sl=0)])
        self.assertEqual(self.f.broker.items[1].sl, 1.095)

    def test_entry_deviation_rejected(self):
        self.f.broker.specs['EURUSD'].price = 1.102
        self.send([Row(1)])
        self.assertEqual(self.f.broker.sent, 0)

    def test_margin_rejected(self):
        self.f.broker.balance = 10
        self.send([Row(1)])
        self.assertEqual(self.f.broker.sent, 0)

    def test_broker_rejection_not_retried(self):
        self.f.broker.next_outcome = 'reject'
        self.send([Row(1)])
        for _ in range(5):
            self.send([Row(1)])
        self.assertEqual(self.f.broker.sent, 1)

    def test_lost_ack_never_duplicates(self):
        self.f.broker.next_outcome = 'uncertain'
        self.send([Row(1)])
        for _ in range(5):
            self.send([Row(1)])
        self.assertEqual(self.f.broker.sent, 1)
        self.assertEqual(len(self.f.broker.items), 1)

    def test_restart_preserves_receipts(self):
        self.send([Row(1)])
        self.f = self.f.restart()
        self.f.paused = False
        self.send([Row(1)])
        self.assertEqual(self.f.broker.sent, 1)

    def test_daily_target_flattens_and_blocks(self):
        self.send([Row(1)])
        self.f.daily_realized = 150
        self.send([Row(1), Row(2)])
        self.assertTrue(self.f.locked)
        self.assertFalse(self.f.broker.items)
        self.assertEqual(self.f.broker.sent, 1)
        self.f.daily_realized = 0
        self.send([Row(3)])
        self.assertTrue(self.f.locked)
        self.assertEqual(self.f.broker.sent, 1)

    def test_daily_loss_independent_of_stale_source(self):
        self.send([Row(1)])
        self.f.daily_realized = -100
        self.send([], stamp=self.now-99)
        self.assertTrue(self.f.locked)
        self.assertFalse(self.f.broker.items)

    def test_unrelated_positions_not_closed_by_source(self):
        self.f.broker.items[999] = Row(999)
        self.send([])
        self.assertIn(999, self.f.broker.items)

    def test_increasing_leader_volume_does_not_add_risk(self):
        self.send([Row(1)])
        self.send([replace(Row(1), volume=.2)])
        self.assertEqual(self.f.broker.sent, 1)
        self.assertAlmostEqual(self.f.broker.items[1].volume, .1)

    def test_sell_risk_and_target(self):
        self.send([Row(1, type=1, sl=1.105, tp=1.09)])
        self.assertEqual(self.f.broker.items[1].type, 1)
        self.assertAlmostEqual(self.f.broker.items[1].volume, .1)

    def test_wire_round_trip(self):
        snap = Snapshot.loads(self.wire([Row(1), Row(2, type=5, sl=1.105, tp=1.09)]))
        self.assertEqual(snap.dumps(), self.wire(snap.rows))


if __name__ == '__main__':
    unittest.main(verbosity=2)
