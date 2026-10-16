import os

import cv2

# Optional cap on OpenCV worker threads (e.g. CV_THREADS=1 on small hosts or sandboxes
# where OpenCV's thread pool is unavailable).
if os.environ.get("CV_THREADS"):
    cv2.setNumThreads(int(os.environ["CV_THREADS"]))
