import os
import sys
import tempfile
from pathlib import Path

os.environ["JOBS_DIR"] = tempfile.mkdtemp(prefix="bass-tab-tests-")
sys.path.insert(0, str(Path(__file__).parents[1]))
