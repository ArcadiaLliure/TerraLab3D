import asyncio

from terralab3d.infrastructure.websocket_bridge import WebSocketBridge


def test_frontend_ready_is_dispatched_once_per_connection() -> None:
    bridge = WebSocketBridge()
    ready_notifications = 0

    def on_ready(_message: dict[str, object]) -> None:
        nonlocal ready_notifications
        ready_notifications += 1

    bridge.on("frontend_ready", on_ready)

    async def scenario() -> None:
        handshake_complete = False
        message = {"type": "frontend_ready", "protocolVersion": 3}
        handshake_complete = await bridge._dispatch_connection_message(
            message,
            handshake_complete=handshake_complete,
        )
        handshake_complete = await bridge._dispatch_connection_message(
            message,
            handshake_complete=handshake_complete,
        )
        assert handshake_complete

    asyncio.run(scenario())
    assert ready_notifications == 1


def test_handshake_i_recursos_asincrons_es_destinen_a_la_seva_vista():
    class Socket:
        closed=False
        def __init__(self):self.messages=[];self.binary=[]
        async def send_json(self,msg):self.messages.append(msg)
        async def send_bytes(self,msg):self.binary.append(msg)
    async def scenario():
        bridge=WebSocketBridge();a,b=Socket(),Socket();bridge._clients={a,b}
        bridge._client_ids={a:'a',b:'b'}
        for socket,owner in ((a,'a'),(b,'b')):
            await bridge._dispatch_connection_message({'type':'frontend_ready','protocolVersion':3},
                handshake_complete=False,client=socket,client_id=owner)
        assert [m['sessionId'] for m in a.messages]==['a']
        assert [m['sessionId'] for m in b.messages]==['b']
        async def probe(data):
            async def child():
                await asyncio.sleep(0)
                await bridge.send_view({'view':bridge.current_client_id})
                await bridge.send_binary_resource('fixture','1',{'viewId':data.get('owner',bridge.current_client_id)},b'fixture')
            await asyncio.create_task(child())
        bridge.on('probe',probe)
        await asyncio.gather(*[bridge._dispatch_connection_message({'type':'probe'},
            handshake_complete=True,client=socket,client_id=owner) for socket,owner in ((a,'a'),(b,'b'))])
        assert a.messages[-1]=={'view':'a'} and b.messages[-1]=={'view':'b'}
        assert len(a.binary)==len(b.binary)==1
        await bridge._dispatch_connection_message({'type':'probe','owner':'a'},handshake_complete=True,client=b,client_id='b')
        assert len(a.binary)==len(b.binary)==1, 'el resync d’una vista no reenvia dades d’una altra'
        assert bridge.current_client_id==''
        await bridge.send_star_catalog_status({'type':'star_catalog_status','deepResidentCount':99},deep_counts={'a':9,'b':48})
        assert a.messages[-1]['deepResidentCount']==9
        assert b.messages[-1]['deepResidentCount']==48
    asyncio.run(scenario())
