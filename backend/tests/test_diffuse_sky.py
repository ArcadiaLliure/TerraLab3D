"""Separació de pics, conservació d'estructura i migració de recursos."""
import numpy as np
import hashlib
import json
from dataclasses import replace
from terralab3d.domain.identifiers import ResourceId, VariantId
from terralab3d.infrastructure.adapters.file_assets.diffuse_sky import remove_stellar_peaks
from terralab3d.infrastructure.resources.layer_database import LayerDatabase


def test_retira_estrelles_sense_inventar_estructura_difusa():
    y,x=np.mgrid[:192,:384]
    cloud=.08+.2*np.exp(-((x-192)**2+(y-96)**2)/(2*80**2))
    peak=3*np.exp(-((x-40)**2+(y-40)**2)/(2*2.0**2))
    image=np.stack([cloud+peak,.8*(cloud+peak),.6*(cloud+peak)],axis=-1).astype('float32')
    result=remove_stellar_peaks(image)
    assert result[40,40,0]<cloud[40,40]*1.05
    assert abs(result[96,192,0]/cloud[96,192]-1)<.05
    assert np.isfinite(result).all() and result.min()>=0
    assert np.max(abs(result[...,1]/result[...,0]-.8))<.00001


def test_catalogs_antics_incorporen_la_nova_font_sense_perdre_variants():
    descriptor=LayerDatabase._diffuse_sky_descriptor()
    legacy=replace(descriptor,id=ResourceId('sky.milky_way'),name='Variant pròpia preservada')
    migrated=LayerDatabase._migrate_catalog({legacy.id:legacy})
    assert migrated[descriptor.id]==descriptor
    assert migrated[legacy.id]==legacy
    assert descriptor.variants[0].source_url.endswith('eso0932a.tif')
    assert descriptor.credits[0]=='ESO/S. Brunier'
    custom=replace(descriptor,name='Configuració personal')
    assert LayerDatabase._migrate_catalog({legacy.id:legacy,custom.id:custom})[custom.id]==custom


def test_descoberta_local_verifica_hash_i_rebutja_corrupcio(monkeypatch,tmp_path):
    from terralab3d.infrastructure.adapters.file_assets import diffuse_sky
    from terralab3d.infrastructure.app_paths import resolve_derived_resource_dir
    from terralab3d.infrastructure.resources.installation_repository import ResourceInstallationRepository
    monkeypatch.setenv('TERRALAB_DATA_ROOT',str(tmp_path/'library'))
    monkeypatch.setenv('TERRALAB_STATE_ROOT',str(tmp_path/'state'))
    source=tmp_path/'library/data/sky/milky-way/eso0932a.tif'
    source.parent.mkdir(parents=True);source.write_bytes(b'font de prova')
    source_hash=hashlib.sha256(source.read_bytes()).hexdigest()
    monkeypatch.setattr(diffuse_sky,'DIFFUSE_SOURCE_SHA256',source_hash)
    derived=resolve_derived_resource_dir('sky.milky_way.diffuse')/f'{diffuse_sky.DIFFUSE_PROCESSOR_VERSION}.png'
    derived.parent.mkdir(parents=True,exist_ok=True);derived.write_bytes(b'derivat de prova')
    derived.with_suffix('.manifest.json').write_text(json.dumps({'sourceSha256':source_hash,
        'renderSha256':hashlib.sha256(derived.read_bytes()).hexdigest(),'processorVersion':diffuse_sky.DIFFUSE_PROCESSOR_VERSION}),encoding='utf-8')
    repo=ResourceInstallationRepository();repo.discover_existing_resources()
    ids=(ResourceId('sky.milky_way.diffuse'),VariantId('eso-diffuse-3k'))
    assert repo.get_resource_state(*ids)['status']=='READY'
    derived.write_bytes(b'fitxer alterat')
    repo.discover_existing_resources()
    assert repo.get_resource_state(*ids)['status']=='ERROR'
