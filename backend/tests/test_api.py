import json
import uuid

import main
import pipeline
import pytest
from fastapi.testclient import TestClient
from make_fixture import build

TUNING = json.dumps({"name": "EADG", "strings": [43, 38, 33, 28]})
client = TestClient(main.app)


def upload(name="a.wav", data=b"not audio", tuning=TUNING):
    return client.post("/api/transcribe", files={"file": (name, data)}, data={"tuning": tuning})


@pytest.mark.parametrize("bad", ['{"name":"x","strings":[43,38,33]}', '{"name":"x","strings":[28,33,38,43]}', "nope"])
def test_rejects_bad_tuning(bad):
    assert upload(tuning=bad).status_code == 422


def test_rejects_bad_files_and_ids():
    assert upload("evil.exe").status_code == 415
    assert upload(data=b"").status_code == 413
    assert client.get("/api/status/..%2f..%2fsecret").status_code in (404, 422)
    assert client.get(f"/api/status/{uuid.uuid4()}").status_code == 404


def test_unreadable_audio_fails_with_a_message_and_cleans_up(capsys):
    job = upload().json()["job_id"]
    status = client.get(f"/api/status/{job}").json()
    assert (status["status"], status["stepLabel"]) == ("failed", "No readable audio track was found in this file")
    # The Windows app reads this line, see OnLine in desktop/ServerApp.cs.
    last = [line for line in capsys.readouterr().out.splitlines() if line.startswith("IMPORT ")][-1]
    assert json.loads(last[7:]) == {"id": job, "title": "a", **status}
    assert [p.name for p in (main.JOBS_DIR / job).iterdir()] == ["status.json"]
    assert client.get(f"/api/export/{job}/gp5").status_code == 409


@pytest.mark.parametrize("url", ["file:///etc/passwd", "http://127.0.0.1:8000/x", "http://[::1]/", "http://169.254.169.254/",
                                 "http://192.168.1.1/", "http://localhost/a.mp3", "http://[bad"])
def test_private_links_are_refused(url):
    with pytest.raises(pipeline.PipelineError):
        pipeline.check_public_url(url)


def test_interrupted_jobs_fail_on_startup():
    job = main.new_job()
    main.active.clear()
    with TestClient(main.app) as fresh:
        assert fresh.get(f"/api/status/{job}").json()["status"] == "failed"


def test_export_of_an_edited_song():
    case = build()["cases"][0]
    song = {**case, "notes": case["solved"]}
    assert client.post("/api/export/alphatex", json=song).text == case["alphaTex"]
    assert client.post("/api/export/gp5", json={**song, "title": "日本/語"}).content[1:19] == b"FICHIER GUITAR PRO"
    song["notes"] = [{**song["notes"][0], "string": 5}]
    assert client.post("/api/export/gp5", json=song).status_code == 422
