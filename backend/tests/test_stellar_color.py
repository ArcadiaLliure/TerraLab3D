"""Color espectral: oracle tabulat, bandes separades i fotometria immutable."""
import asyncio
import json
from pathlib import Path

import numpy as np
import pytest

from terralab3d.domain.stars.calculations import bp_rp_to_rgb_uint8
from terralab3d.domain.stars.models import StarBatch
from terralab3d.domain.stars.photometry import visual_values
from terralab3d.domain.stars.stellar_color import bp_rp_color_temperature, temperature_to_srgb_uint8


def test_oracle_cie_independent():
    path=Path(__file__).resolve().parents[2]/'docs/evidencies/pas19.1/color/oracle-espectral.json'
    for row in json.loads(path.read_text())['samples']:
        actual=temperature_to_srgb_uint8(row['temperature']).astype(int)
        assert np.max(np.abs(actual-np.array(row['referenceSrgb'])))<=3


def test_continuitat_i_absencia_de_salts_de_paleta():
    index=np.linspace(-.46,3.46,20000)
    t=bp_rp_color_temperature(index)
    assert np.all(np.diff(t)<=0)
    colors=bp_rp_to_rgb_uint8(index).astype(int)
    assert np.max(np.abs(np.diff(colors,axis=0)))<=1
    assert colors[0,2]>colors[0,0] and colors[-1,0]>colors[-1,2]


def test_colors_absents_neutres_i_limits_finites():
    colors=bp_rp_to_rgb_uint8(np.array([np.nan,np.inf,-np.inf,-100,100]))
    assert np.array_equal(colors[:3],np.full((3,3),255,dtype='uint8'))
    assert np.array_equal(colors[3:],bp_rp_to_rgb_uint8(np.array([-.46105286572692594,3.4674909465064463])))


def test_bv_no_es_bp_rp_i_no_altera_magnituds():
    # Mateix índex numèric en bandes diferents: el color no ha de coincidir.
    batch=StarBatch([1,2],[0,0],[5,5],[.82,np.nan],[1,0],
        simbad={1:dict(v=5.,b=5.82)})
    before=[a.copy() for a in (batch.mag,batch.bp_rp,batch.source_id)]
    visual,colors=visual_values(batch)
    assert not np.array_equal(colors[0],colors[1])
    assert visual[0]==pytest.approx(5.15247,abs=1e-5)
    assert visual[1]==5
    for actual,expected in zip((batch.mag,batch.bp_rp,batch.source_id),before):
        assert np.array_equal(actual,expected,equal_nan=True)


def test_bv_blau_de_la_font_assenyalada_i_priors_gaia():
    batch=StarBatch([1,2],[0,0],[5.13,5.13],[np.nan,.17],[0,2],
        simbad={0:dict(v=5.13,b=5.15),1:dict(v=5.13,b=6.9)})
    _,colors=visual_values(batch)
    assert colors[0,2]>colors[0,0]  # B−V=0,02 no és groc.
    assert np.array_equal(colors[1],bp_rp_to_rgb_uint8(np.array([.17]))[0])


def test_buffer_publica_model_color_i_valors_sense_mutar_cataleg():
    from terralab3d.application.star_coordinator import StarCoordinator
    from terralab3d.domain.stars.models import StarResourceRole
    from terralab3d.domain.stars.stellar_color import COLOR_MODEL_ID
    async def exercise():
        published=[]
        async def capture(*args):published.append(args)
        coordinator=StarCoordinator()
        coordinator._resource_publisher=capture
        batch=StarBatch([10,20],[0,0],[4,5],[.17,1.5],[21,22])
        await coordinator._build_and_publish_resource('stars:test',StarResourceRole.GENERAL,batch)
        _,_,metadata,buffer=published[0]
        layout=metadata['bufferLayout']['colors']
        colors=np.frombuffer(buffer,dtype='uint8',count=layout['length'],offset=layout['offset']).reshape(-1,3)
        assert metadata['colorModelId']==COLOR_MODEL_ID
        assert np.array_equal(colors,bp_rp_to_rgb_uint8(batch.bp_rp))
        assert batch.source_id.tolist()==[21,22] and batch.mag.tolist()==[4,5]
    asyncio.run(exercise())


def test_bv_extrem_no_es_blanqueja_i_extincio_opcional_augmenta_temperatura():
    batch=StarBatch([1,2],[0,0],[4,5],[np.nan,np.nan],[0,0],
        simbad={0:dict(v=4.0,b=6.6),1:dict(v=5.0,b=4.3)})
    before_b=(batch.simbad[0]['b'],batch.simbad[1]['b'])
    _,colors=visual_values(batch)
    assert colors[0,0]>colors[0,2] and not np.array_equal(colors[0],np.array([255,255,255],dtype='uint8'))
    assert colors[1,2]>colors[1,0]
    assert (batch.simbad[0]['b'],batch.simbad[1]['b'])==before_b

    observed=bp_rp_color_temperature(np.array([1.2,1.2]))
    dereddened=bp_rp_color_temperature(np.array([1.2,1.2]),e_bp_rp=np.array([0.4,np.nan]))
    assert dereddened[0]>observed[0]
    assert dereddened[1]==pytest.approx(observed[1])
