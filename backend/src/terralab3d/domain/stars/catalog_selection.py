"""Política de selecció de catàlegs segons la disponibilitat real."""

CATALOG_MODES = ("simbad", "gaia", "combined")


def select_catalog_mode(preferred, *, simbad, gaia):
    available = {"simbad": simbad, "gaia": gaia, "combined": simbad and gaia}
    if preferred in available and available[preferred]:
        return preferred
    return "combined" if simbad and gaia else "simbad" if simbad else "gaia" if gaia else None
