#!/usr/bin/env python3
import sys
import os

# Add linux package root to PYTHONPATH
script_dir = os.path.dirname(os.path.realpath(__file__))
sys.path.insert(0, script_dir)

from ghelper.main import main

if __name__ == "__main__":
    sys.exit(main())

