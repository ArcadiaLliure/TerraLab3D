import pytest

from terralab3d.infrastructure.resources.acquirers import ResourceVerificationError, _url_filename, _verify_content_range
from terralab3d.infrastructure.resources.download_manager import _url_filename as manager_filename


def test_query_string_does_not_contaminate_download_filename() -> None:
    url = "https://zenodo.org/records/17294744/files/nightlights.tif?download=1#fragment"
    assert _url_filename(url) == "nightlights.tif"
    assert manager_filename(url) == "nightlights.tif"


def test_resume_rejects_wrong_content_range() -> None:
    _verify_content_range(206, "bytes 128-255/256", 128)
    with pytest.raises(ResourceVerificationError, match="Content-Range"):
        _verify_content_range(206, "bytes 0-127/256", 128)
    with pytest.raises(ResourceVerificationError, match="Content-Range"):
        _verify_content_range(206, None, 128)
