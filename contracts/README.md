# Contractes entre backend i frontend

Els esquemes defineixen comandes, esdeveniments, deltes d’escena, descriptors de recursos i resultats de picking. Els missatges de control són petits; les dades grans viatgen mitjançant handles binaris versionats.

El bridge vigent utilitza **protocol 3**. `handshake_ack.sessionId` identifica la connexió i només es retorna a qui l'ha oberta; un bundle anterior ha de recarregar-se. La configuració científica d'observació i el catàleg general es comparteixen. Els snapshots de profunditat i els recursos de camp inclouen `viewId`, amb lliurament exclusiu a la connexió propietària. El recurs és `stars:deep:camera:<viewId>`; `stars:deep:camera` és l'àlies local del renderer per al camp actiu.

La consulta conserva la seva revisió local; cancel·lar-la o desconnectar retira només la feina, les dades binàries i el picking del seu propietari. El resync no reenvia camps d'altres connexions. Les respostes de picking tornen a la connexió sol·licitant, encara que dues vistes utilitzin el mateix `requestId`. Una reconnexió adquireix un identificador nou i substitueix el recurs antic quan la nova versió està preparada. [Prova de dues vistes i continuïtat](../docs/evidencies/pas5.1/seguiment-continu/README.md).
