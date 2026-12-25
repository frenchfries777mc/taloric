"""finch_run.py 시험: 가짜 kaggle 명령으로 흐름을 돌려 본다.  python -m unittest train/kaggle/test_finch_run.py"""
import json
import os
import stat
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import finch_run as F  # noqa: E402

FAKE = r'''#!/usr/bin/env python3
import os, sys
d = os.environ["FAKE_DIR"]
a = sys.argv[1:]
if a[:2] == ["kernels", "push"]:
    open(os.path.join(d, "pushed"), "w").write(open(os.path.join(a[3], "kernel-metadata.json")).read()); print("Kernel version 1 successfully pushed")
elif a[:2] == ["kernels", "status"]:
    n = int(open(os.path.join(d, "n")).read()) if os.path.exists(os.path.join(d, "n")) else 0
    open(os.path.join(d, "n"), "w").write(str(n + 1))
    seq = os.environ["FAKE_SEQ"].split(",")
    print('x/y has status "KernelWorkerStatus.%s"' % seq[min(n, len(seq) - 1)])
elif a[:2] == ["kernels", "output"]:
    out = a[4]; os.makedirs(out, exist_ok=True)
    if os.environ.get("FAKE_GGUF") == "1":
        open(os.path.join(out, "adapter.gguf"), "wb").write(b"GGUF" + b"0" * (2 << 20))
    open(os.path.join(out, "x.log"), "w").write("로그 끝 LOGTAIL")
'''


class T(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        b = os.path.join(self.d, "bin"); os.makedirs(b)
        p = os.path.join(b, "kaggle"); open(p, "w").write(FAKE); os.chmod(p, os.stat(p).st_mode | stat.S_IEXEC)
        self.old = dict(os.environ)
        os.environ.update(PATH=b + os.pathsep + os.environ["PATH"], FAKE_DIR=self.d, KAGGLE_USERNAME="u", KAGGLE_KEY="k", HF_TOKEN="h")
        self.job = os.path.join(self.d, "job.json")
        json.dump({"target": "code", "data_url": "https://x/t.jsonl", "hf_repo": "me/lora"}, open(self.job, "w"))
        self.active = os.path.join(self.d, "active.json")
        json.dump({"base": {"repo": "a", "file": "b"}, "lora": None, "chat": {"base": {"repo": "c", "file": "d"}, "lora": None}}, open(self.active, "w"))
        self.up = []
        F.upload = lambda path, repo, name: self.up.append((repo, name))
        F.time.sleep = lambda s: None

    def tearDown(self):
        os.environ.clear(); os.environ.update(self.old)

    def run_main(self, *extra):
        return F.main([self.job, "--work", os.path.join(self.d, "w"), "--active", self.active, *extra])

    def test_success_updates_active_code_slot(self):
        os.environ.update(FAKE_SEQ="QUEUED,RUNNING,RUNNING,COMPLETE", FAKE_GGUF="1")
        self.assertEqual(self.run_main(), 0)
        a = json.load(open(self.active))
        self.assertEqual(a["lora"]["repo"], "me/lora"); self.assertTrue(a["lora"]["file"].startswith("adapter-")); self.assertIsNone(a["chat"]["lora"])
        self.assertEqual(self.up[0][0], "me/lora")
        meta = json.load(open(os.path.join(self.d, "pushed")))
        self.assertEqual(meta["id"], "u/taloric-finch-train")
        nb = json.load(open(os.path.join(self.d, "w", "kernel", "finch.ipynb")))
        self.assertIn('"upload": false', "".join(nb["cells"][0]["source"]))
        self.assertNotIn("me/lora", "".join(nb["cells"][0]["source"]))

    def test_chat_target(self):
        json.dump({"target": "chat", "data_url": "https://x/t", "hf_repo": "me/lora"}, open(self.job, "w"))
        os.environ.update(FAKE_SEQ="RUNNING,COMPLETE", FAKE_GGUF="1")
        self.assertEqual(self.run_main(), 0)
        a = json.load(open(self.active)); self.assertIsNone(a["lora"]); self.assertEqual(a["chat"]["lora"]["repo"], "me/lora")

    def test_stale_complete_is_not_trusted(self):
        os.environ.update(FAKE_SEQ="COMPLETE,COMPLETE,QUEUED,COMPLETE", FAKE_GGUF="1")
        self.assertEqual(self.run_main(), 0)
        self.assertGreaterEqual(int(open(os.path.join(self.d, "n")).read()), 4)

    def test_error_reports_log(self):
        os.environ.update(FAKE_SEQ="RUNNING,ERROR")
        with self.assertRaises(RuntimeError) as c:
            self.run_main()
        self.assertIn("LOGTAIL", str(c.exception))

    def test_missing_gguf(self):
        os.environ.update(FAKE_SEQ="RUNNING,COMPLETE", FAKE_GGUF="0")
        with self.assertRaises(RuntimeError):
            self.run_main()

    def test_timeout_returns_75(self):
        os.environ.update(FAKE_SEQ="RUNNING")
        t = [0]
        F.time.time = lambda: t.__setitem__(0, t[0] + 3000) or t[0]
        try:
            self.assertEqual(self.run_main("--max-minutes", "60"), 75)
        finally:
            import time as _t; F.time.time = _t.time

    def test_no_data_and_no_secrets(self):
        json.dump({"data_url": "", "hf_repo": "me/lora"}, open(self.job, "w"))
        with self.assertRaises(RuntimeError):
            self.run_main()
        json.dump({"data_url": "x", "hf_repo": "me/lora"}, open(self.job, "w"))
        del os.environ["HF_TOKEN"]
        with self.assertRaises(RuntimeError) as c:
            self.run_main()
        self.assertIn("HF_TOKEN", str(c.exception))


if __name__ == "__main__":
    unittest.main()
