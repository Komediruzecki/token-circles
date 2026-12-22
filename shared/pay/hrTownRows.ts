/**
 * The income tax rates of every Croatian town and municipality, written by scripts/pay-towns.mjs.
 * Change a year there, not here; docs/pay-rules.md has the yearly steps.
 *
 * Codes, names, rates and the decision that set them: the tax administration's yearly tables.
 * Counties: the act on the areas of counties, towns and municipalities (NN 86/06 to 110/15). `half`:
 * residents pay half the monthly tax (Vukovar, and group I of NN 3/24 no. 60).
 * Kutina's 2027 rates come from NN 148/26 no. 1885, printed after the table for 2027 was made.
 */

/** The day each year's table was made, and the day the gazette was last searched for later decisions. */
export const HR_TOWN_TABLES: Record<number, { made: string; checked: string }> = {
  2026: { made: '2025-12-16', checked: '2026-12-22' },
  2027: { made: '2026-12-18', checked: '2026-12-22' },
};

export const HR_TOWN_ROWS = `
code|name|county|cut|2026|2027
19|Andrijaševci|Vukovarsko-srijemska||20/30 NN 157/23|20/30 NN 157/23
27|Antunovac|Osječko-baranjska||20/30 NN 153/23|20/30 NN 153/23
35|Babina Greda|Vukovarsko-srijemska|half|20/30 NN 33/25|20/30 NN 33/25
43|Bakar|Primorsko-goranska||20/30 NN 114/23|20/30 NN 114/23
51|Bale – Valle|Istarska||20/30 NN 157/23|20/30 NN 157/23
60|Barban|Istarska||20/30 NN 157/23|20/30 NN 157/23
78|Barilović|Karlovačka||20/30 NN 114/23|20/30 NN 114/23
86|Baška|Primorsko-goranska||15/25 NN 143/23|15/25 NN 143/23
94|Baška Voda|Splitsko-dalmatinska||17/27 NN 151/23|17/27 NN 151/23
108|Bebrina|Brodsko-posavska||20/30 NN 157/23|20/30 NN 157/23
116|Bedekovčina|Krapinsko-zagorska||20/30 NN 114/23|20/30 NN 114/23
5509|Bedenica|Zagrebačka||20/30 NN 8/25|20/30 NN 8/25
124|Bednja|Varaždinska||20/30 NN 157/23|20/30 NN 157/23
132|Beli Manastir|Osječko-baranjska||21/27 NN 150/25|21/27 NN 150/25
159|Belica|Međimurska||20/30 NN 114/23|20/30 NN 114/23
167|Belišće|Osječko-baranjska||20/30 NN 152/24|20/30 NN 152/24
175|Benkovac|Zadarska||20/30 NN 114/23|20/30 NN 114/23
183|Berek|Bjelovarsko-bilogorska|half|20/30 NN 114/23|20/30 NN 114/23
191|Beretinec|Varaždinska||20/30 NN 153/23|20/30 NN 153/23
205|Bibinje|Zadarska||20/30 NN 114/23|20/30 NN 114/23
6211|Bilice|Šibensko-kninska||20/30 NN 143/23|20/30 NN 143/23
213|Bilje|Osječko-baranjska||20/30 NN 151/23|20/30 NN 151/23
221|Biograd na Moru|Zadarska||20/30 NN 114/23|20/30 NN 114/23
3107|Biskupija|Šibensko-kninska|half|20/30 NN 153/23|20/30 NN 153/23
5479|Bistra|Zagrebačka||20/30 NN 114/23|20/30 NN 114/23
230|Bizovac|Osječko-baranjska||20/30 NN 145/23|20/30 NN 145/23
248|Bjelovar|Bjelovarsko-bilogorska||18/25 NN 143/23, 75/24|18/25 NN 143/23, 75/24
256|Blato|Dubrovačko-neretvanska||20/30 NN 114/23|20/30 NN 114/23
264|Bogdanovci|Vukovarsko-srijemska||20/30 NN 114/23|20/30 NN 114/23
272|Bol|Splitsko-dalmatinska||20/30 NN 153/23|20/30 NN 153/23
299|Borovo|Vukovarsko-srijemska|half|20/30 NN 151/23|20/30 NN 151/23
302|Bosiljevo|Karlovačka||20/30 NN 114/23|20/30 NN 114/23
329|Bošnjaci|Vukovarsko-srijemska|half|20/30 NN 114/23|20/30 NN 114/23
337|Brckovljani|Zagrebačka||20/30 NN 148/23|20/30 NN 148/23
345|Brdovec|Zagrebačka||20/30 NN 146/23|20/30 NN 146/23
779|Brela|Splitsko-dalmatinska||20/30 NN 114/23|20/30 NN 114/23
353|Brestovac|Požeško-slavonska||20/30 NN 114/23|20/30 NN 114/23
361|Breznica|Varaždinska||20/30 NN 30/25|20/30 NN 30/25
1511|Breznički Hum|Varaždinska||20/30 NN 114/23|20/30 NN 114/23
370|Brinje|Ličko-senjska||20/30 NN 34/25|20/30 NN 34/25
388|Brod Moravice|Primorsko-goranska||20/30 NN 114/23|20/30 NN 114/23
396|Brodski Stupnik|Brodsko-posavska||20/30 NN 158/23|20/30 NN 158/23
400|Brtonigla – Verteneglio|Istarska||20/30 NN 157/23|20/30 NN 157/23
418|Budinščina|Krapinsko-zagorska||20/30 NN 114/23|20/30 NN 114/23
426|Buje – Buie|Istarska||20/30 NN 147/23|20/30 NN 147/23
5673|Bukovlje|Brodsko-posavska||20/30 NN 114/23|20/30 NN 114/23
434|Buzet|Istarska||21/31 NN 33/25|21/31 NN 33/25
442|Cerna|Vukovarsko-srijemska||20/30 NN 148/23|20/30 NN 148/23
469|Cernik|Brodsko-posavska||20/30 NN 114/23|20/30 NN 114/23
477|Cerovlje|Istarska||20/30 NN 114/23|20/30 NN 114/23
485|Cestica|Varaždinska||20/30 NN 114/23|20/30 NN 114/23
493|Cetingrad|Karlovačka|half|20/30 NN 114/23|20/30 NN 114/23
507|Cista Provo|Splitsko-dalmatinska|half|20/30 NN 114/23|20/30 NN 114/23
515|Civljane|Šibensko-kninska|half|15/25 NN 35/25|15/25 NN 35/25
523|Cres|Primorsko-goranska||20/30 NN 114/23|20/30 NN 114/23
531|Crikvenica|Primorsko-goranska||20/30 NN 114/23|20/30 NN 114/23
540|Crnac|Virovitičko-podravska||20/30 NN 141/23|20/30 NN 141/23
558|Čabar|Primorsko-goranska||19/30 NN 35/25|19/30 NN 35/25
566|Čačinci|Virovitičko-podravska||20/30 NN 146/23|20/30 NN 146/23
574|Čađavica|Virovitičko-podravska|half|20/25 NN 154/23|20/25 NN 154/23
582|Čaglin|Požeško-slavonska|half|20/30 NN 157/23|20/30 NN 157/23
604|Čakovec|Međimurska||20/30 NN 114/23|20/30 NN 114/23
612|Čavle|Primorsko-goranska||20/30 NN 114/23|20/30 NN 114/23
639|Čazma|Bjelovarsko-bilogorska||20/30 NN 114/23|20/30 NN 114/23
647|Čeminac|Osječko-baranjska||20/25 NN 157/23|20/25 NN 157/23
655|Čepin|Osječko-baranjska||20/30 NN 16/25|20/30 NN 16/25
663|Darda|Osječko-baranjska|half|20/30 NN 153/23|20/30 NN 153/23
671|Daruvar|Bjelovarsko-bilogorska||21/30 NN 129/25|21/30 NN 129/25
680|Davor|Brodsko-posavska|half|20/30 NN 114/23|20/30 NN 114/23
6033|Dekanovec|Međimurska||20/30 NN 114/23|20/30 NN 114/23
698|Delnice|Primorsko-goranska||20/30 NN 114/23|20/30 NN 114/23
701|Desinić|Krapinsko-zagorska||20/30 NN 114/23|20/30 NN 114/23
710|Dežanovac|Bjelovarsko-bilogorska||20/30 NN 6/25|20/30 NN 6/25
728|Dicmo|Splitsko-dalmatinska||20/30 NN 144/23, 33/25|20/30 NN 144/23, 33/25
744|Dobrinj|Primorsko-goranska||20/30 NN 114/23|20/30 NN 114/23
752|Domašinec|Međimurska||20/30 NN 114/23|20/30 NN 114/23
787|Donja Dubrava|Međimurska||20/30 NN 114/23|20/30 NN 114/23
5762|Donja Motičina|Osječko-baranjska||20/30 NN 114/23|20/30 NN 114/23
795|Donja Stubica|Krapinsko-zagorska||21/31 NN 33/25|21/31 NN 33/25
809|Donja Voća|Varaždinska||20/30 NN 35/25|20/30 NN 35/25
817|Donji Andrijevci|Brodsko-posavska||20/30 NN 55/24|20/30 NN 55/24
825|Donji Kraljevec|Međimurska||20/30 NN 114/23|20/30 NN 114/23
833|Donji Kukuruzari|Sisačko-moslavačka|half|20/30 NN 114/23|20/30 NN 114/23
841|Donji Lapac|Ličko-senjska|half|20/30 NN 157/23|20/30 NN 157/23
868|Donji Miholjac|Osječko-baranjska||20/30 NN 147/23|20/30 NN 147/23
892|Donji Vidovec|Međimurska||20/30 NN 114/23|20/30 NN 114/23
5681|Dragalić|Brodsko-posavska|half|20/30 NN 33/25|20/30 NN 33/25
906|Draganić|Karlovačka||20/30 NN 6/25|20/30 NN 6/25
914|Draž|Osječko-baranjska|half|20/30 NN 114/23|20/30 NN 114/23
922|Drenovci|Vukovarsko-srijemska|half|20/30 NN 153/23|20/30 NN 153/23
949|Drenje|Osječko-baranjska|half|20/30 NN 151/23|20/30 NN 151/23
957|Drniš|Šibensko-kninska||20/25 NN 151/23|20/25 NN 151/23
965|Drnje|Koprivničko-križevačka||20/30 NN 114/23|20/30 NN 114/23
973|Dubrava|Zagrebačka||20/30 NN 114/23|20/30 NN 114/23
5495|Dubravica|Zagrebačka||20/30 NN 114/23|20/30 NN 114/23
5983|Dubrovačko Primorje|Dubrovačko-neretvanska||20/30 NN 114/23|20/30 NN 114/23
981|Dubrovnik|Dubrovačko-neretvanska||20/30 NN 114/23|20/30 NN 114/23
990|Duga Resa|Karlovačka||21/31 NN 6/25|21/31 NN 6/25
1007|Dugi Rat|Splitsko-dalmatinska||20/30 NN 157/23|20/30 NN 157/23
1015|Dugo Selo|Zagrebačka||20/30 NN 153/23|20/30 NN 153/23
5851|Dugopolje|Splitsko-dalmatinska||20/30 NN 114/23|20/30 NN 114/23
1023|Dvor|Sisačko-moslavačka|half|20/30 NN 157/23|20/30 NN 157/23
1031|Đakovo|Osječko-baranjska||20/30 NN 114/23|20/30 NN 114/23
1040|Đelekovec|Koprivničko-križevačka||20/30 NN 114/23|20/30 NN 114/23
1058|Đulovac|Bjelovarsko-bilogorska|half|20/30 NN 114/23|20/30 NN 114/23
1066|Đurđenovac|Osječko-baranjska||20/30 NN 151/23|20/30 NN 151/23
1074|Đurđevac|Koprivničko-križevačka||20/30 NN 114/23|20/30 NN 114/23
1082|Đurmanec|Krapinsko-zagorska||20/30 NN 114/23|20/30 NN 114/23
1104|Erdut|Osječko-baranjska|half|20/30 NN 153/23|20/30 NN 153/23
1112|Ernestinovo|Osječko-baranjska||20/30 NN 145/23|20/30 NN 145/23
1139|Ervenik|Šibensko-kninska|half|20/30 NN 114/23|20/30 NN 114/23
1147|Farkaševac|Zagrebačka||20/30 NN 114/23|20/30 NN 114/23
6190|Fažana – Fasana|Istarska||20/30 NN 114/23|20/30 NN 114/23
1155|Ferdinandovac|Koprivničko-križevačka||20/30 NN 114/23|20/30 NN 114/23
1163|Feričanci|Osječko-baranjska||20/30 NN 114/23|20/30 NN 114/23
6297|Funtana – Fontane|Istarska||20/30 NN 114/23|20/30 NN 114/23
1171|Fužine|Primorsko-goranska||20/30 NN 157/23|20/30 NN 157/23
5711|Galovac|Zadarska||20/30 NN 114/23|20/30 NN 114/23
1180|Garčin|Brodsko-posavska||20/30 NN 114/23|20/30 NN 114/23
1198|Garešnica|Bjelovarsko-bilogorska||20/30 NN 114/23|20/30 NN 114/23
1201|Generalski Stol|Karlovačka||20/30 NN 114/23|20/30 NN 114/23
1210|Glina|Sisačko-moslavačka||20/30 NN 147/23|20/30 NN 147/23
1228|Gola|Koprivničko-križevačka||20/30 NN 114/23|20/30 NN 114/23
1236|Goričan|Međimurska||20/30 NN 146/23|20/30 NN 146/23
1244|Gorjani|Osječko-baranjska|half|20/30 NN 114/23|20/30 NN 114/23
6181|Gornja Rijeka|Koprivničko-križevačka||20/30 NN 114/23|20/30 NN 114/23
1252|Gornja Stubica|Krapinsko-zagorska||20/30 NN 114/23|20/30 NN 114/23
5690|Gornja Vrba|Brodsko-posavska||20/30 NN 114/23|20/30 NN 114/23
1279|Gornji Bogićevci|Brodsko-posavska|half|20/30 NN 152/24|20/30 NN 152/24
1295|Gornji Kneginec|Varaždinska||20/30 NN 114/23|20/30 NN 114/23
6041|Gornji Mihaljevec|Međimurska||17/27 NN 6/25|17/27 NN 6/25
1309|Gospić|Ličko-senjska||22/32 NN 154/23, 34/25|22/32 NN 154/23, 34/25
1317|Gračac|Zadarska|half|20/30 NN 114/23|20/30 NN 114/23
1325|Gračišće|Istarska||20/30 NN 152/24|20/30 NN 152/24
1341|Gradac|Splitsko-dalmatinska||20/30 NN 152/24|20/30 NN 152/24
1350|Gradec|Zagrebačka||20/30 NN 114/23|20/30 NN 114/23
1368|Gradina|Virovitičko-podravska|half|20/30 NN 157/23|20/30 NN 157/23
1376|Gradište|Vukovarsko-srijemska||20/30 NN 114/23|20/30 NN 114/23
1384|Grožnjan – Grisignana|Istarska||20/30 NN 151/23|20/30 NN 151/23
1392|Grubišno Polje|Bjelovarsko-bilogorska||20/30 NN 144/23|20/30 NN 144/23
1406|Gundinci|Brodsko-posavska||20/30 NN 114/23|20/30 NN 114/23
1414|Gunja|Vukovarsko-srijemska|half|20/30 NN 157/23|20/30 NN 157/23
5100|Gvozd|Sisačko-moslavačka|half|20/30 NN 114/23|20/30 NN 114/23
1449|Hercegovac|Bjelovarsko-bilogorska||20/30 NN 151/23|20/30 NN 151/23
1457|Hlebine|Koprivničko-križevačka||20/30 NN 157/23|20/30 NN 157/23
1465|Hrašćina|Krapinsko-zagorska||20/30 NN 138/23|20/30 NN 138/23
1481|Hrvace|Splitsko-dalmatinska||20/30 NN 153/23|20/30 NN 153/23
1490|Hrvatska Dubica|Sisačko-moslavačka|half|20/30 NN 114/23|20/30 NN 114/23
1503|Hrvatska Kostajnica|Sisačko-moslavačka||20/30 NN 114/23|20/30 NN 114/23
1520|Hum na Sutli|Krapinsko-zagorska||20/30 NN 114/23|20/30 NN 114/23
1538|Hvar|Splitsko-dalmatinska||20/30 NN 114/23|20/30 NN 114/23
1546|Ilok|Vukovarsko-srijemska||20/30 NN 147/23|20/30 NN 147/23
1554|Imotski|Splitsko-dalmatinska||20/25 NN 156/23|20/25 NN 156/23
1562|Ivanec|Varaždinska||21/31 NN 145/23, 28/25|21/31 NN 145/23, 28/25
1589|Ivanić-Grad|Zagrebačka||21/31 NN 149/25|21/31 NN 149/25
1597|Ivankovo|Vukovarsko-srijemska||20/30 NN 114/23|20/30 NN 114/23
1619|Ivanska|Bjelovarsko-bilogorska||20/30 NN 114/23|20/30 NN 114/23
6092|Jagodnjak|Osječko-baranjska|half|20/30 NN 114/23|20/30 NN 114/23
1635|Jakovlje|Zagrebačka||20/30 NN 114/23|20/30 NN 114/23
1643|Jakšić|Požeško-slavonska||20/30 NN 157/23|20/30 NN 157/23
1651|Jalžabet|Varaždinska||20/30 NN 114/23|20/30 NN 114/23
5991|Janjina|Dubrovačko-neretvanska|half|20/30 NN 114/23|20/30 NN 114/23
1660|Jarmina|Vukovarsko-srijemska||20/30 NN 114/23|20/30 NN 114/23
1678|Jasenice|Zadarska||20/30 NN 114/23|20/30 NN 114/23
1686|Jasenovac|Sisačko-moslavačka|half|20/30 NN 143/23|20/30 NN 143/23
1694|Jastrebarsko|Zagrebačka||20/30 NN 147/23|21/31 NN 141/26
1708|Jelenje|Primorsko-goranska||20/30 NN 114/23|20/30 NN 114/23
1716|Jelsa|Splitsko-dalmatinska||20/30 NN 35/25|20/30 NN 35/25
5525|Jesenje|Krapinsko-zagorska||20/30 NN 114/23|20/30 NN 114/23
1724|Josipdol|Karlovačka||20/30 NN 114/23|20/30 NN 114/23
1732|Kali|Zadarska||20/30 NN 114/23|20/30 NN 114/23
5592|Kalinovac|Koprivničko-križevačka||20/30 NN 114/23|20/30 NN 114/23
5606|Kalnik|Koprivničko-križevačka||20/30 NN 114/23|20/30 NN 114/23
6238|Kamanje|Karlovačka||20/30 NN 5/25|20/30 NN 5/25
1759|Kanfanar|Istarska||20/30 NN 148/23|20/30 NN 148/23
1767|Kapela|Bjelovarsko-bilogorska||15/25 NN 148/23|15/25 NN 148/23
1775|Kaptol|Požeško-slavonska||20/30 NN 145/23|20/30 NN 145/23
1783|Karlobag|Ličko-senjska||20/30 NN 114/23|20/30 NN 114/23
1791|Karlovac|Karlovačka||19/29 NN 147/23, 141/24|19/29 NN 147/23, 141/24
5967|Karojba|Istarska||20/30 NN 157/23|20/30 NN 157/23
1805|Kastav|Primorsko-goranska||20/31 NN 34/25|20/31 NN 34/25
1813|Kaštela|Splitsko-dalmatinska||20/30 NN 114/23|20/30 NN 114/23
5975|Kaštelir-Labinci – Castelliere-S. Domenica|Istarska||20/30 NN 114/23|20/30 NN 114/23
1830|Kijevo|Šibensko-kninska|half|20/30 NN 142/23|20/30 NN 142/23
1848|Kistanje|Šibensko-kninska|half|20/30 NN 114/23|20/30 NN 114/23
1856|Klakar|Brodsko-posavska||20/30 NN 154/23|20/30 NN 154/23
1864|Klana|Primorsko-goranska||20/30 NN 114/23|20/30 NN 114/23
1872|Klanjec|Krapinsko-zagorska||20/30 NN 114/23|20/30 NN 114/23
1899|Klenovnik|Varaždinska||20/30 NN 35/25|20/30 NN 35/25
1902|Klinča Sela|Zagrebačka||20/30 NN 144/23|20/30 NN 144/23
1929|Klis|Splitsko-dalmatinska||20/30 NN 155/24|20/30 NN 155/24
1937|Kloštar Ivanić|Zagrebačka||20/30 NN 114/23|20/30 NN 114/23
1945|Kloštar Podravski|Koprivničko-križevačka||20/30 NN 114/23|20/30 NN 114/23
1953|Kneževi Vinogradi|Osječko-baranjska|half|20/30 NN 114/23|20/30 NN 114/23
1961|Knin|Šibensko-kninska||21/30 NN 152/24|21/30 NN 152/24
6220|Kolan|Zadarska||15/25 NN 117/24|15/25 NN 117/24
1970|Komiža|Splitsko-dalmatinska||20/30 NN 156/23|20/30 NN 156/23
1988|Konavle|Dubrovačko-neretvanska||20/30 NN 114/23|20/30 NN 114/23
1996|Končanica|Bjelovarsko-bilogorska||20/30 NN 33/25|20/30 NN 33/25
2003|Konjščina|Krapinsko-zagorska||20/30 NN 114/23|20/30 NN 114/23
2011|Koprivnica|Koprivničko-križevačka||20/30 NN 114/23|20/30 NN 114/23
2020|Koprivnički Bregi|Koprivničko-križevačka||20/30 NN 114/23|20/30 NN 114/23
2038|Koprivnički Ivanec|Koprivničko-križevačka||20/30 NN 114/23|20/30 NN 114/23
2046|Korčula|Dubrovačko-neretvanska||20/30 NN 114/23|20/30 NN 114/23
5380|Kostrena|Primorsko-goranska||20/30 NN 114/23|20/30 NN 114/23
2054|Koška|Osječko-baranjska||20/30 NN 114/23|20/30 NN 114/23
2062|Kotoriba|Međimurska||20/30 NN 114/23|20/30 NN 114/23
2089|Kraljevec na Sutli|Krapinsko-zagorska||20/30 NN 114/23|20/30 NN 114/23
2097|Kraljevica|Primorsko-goranska||20/30 NN 114/23|20/30 NN 114/23
2119|Krapina|Krapinsko-zagorska||20/30 NN 148/23|20/30 NN 148/23
2127|Krapinske Toplice|Krapinsko-zagorska||20/30 NN 114/23|20/30 NN 114/23
5339|Krašić|Zagrebačka||20/30 NN 114/23|20/30 NN 114/23
5452|Kravarsko|Zagrebačka||20/30 NN 146/23|20/30 NN 146/23
2135|Križ|Zagrebačka||20/30 NN 114/23|20/30 NN 114/23
2143|Križevci|Koprivničko-križevačka||20/30 NN 156/23|20/30 NN 156/23
2151|Krk|Primorsko-goranska||20/30 NN 114/23|20/30 NN 114/23
2160|Krnjak|Karlovačka|half|20/30 NN 157/23|20/30 NN 157/23
2178|Kršan|Istarska||20/30 NN 114/23|20/30 NN 114/23
5720|Kukljica|Zadarska||20/30 NN 114/23|20/30 NN 114/23
2194|Kula Norinska|Dubrovačko-neretvanska||20/30 NN 114/23|20/30 NN 114/23
5533|Kumrovec|Krapinsko-zagorska||20/30 NN 114/23|20/30 NN 114/23
2208|Kutina|Sisačko-moslavačka||20/30 NN 114/23|21/31 NN 148/26
2216|Kutjevo|Požeško-slavonska||20/30 NN 114/23|20/30 NN 114/23
2224|Labin|Istarska||20/30 NN 114/23|20/30 NN 114/23
2232|Lanišće|Istarska||20/30 NN 35/25|20/30 NN 35/25
2259|Lasinja|Karlovačka||20/30 NN 138/24|20/30 NN 138/24
2267|Lastovo|Dubrovačko-neretvanska||20/30 NN 33/25|20/30 NN 33/25
5860|Lećevica|Splitsko-dalmatinska||20/30 NN 114/23|20/30 NN 114/23
2275|Legrad|Koprivničko-križevačka||20/30 NN 114/23|20/30 NN 114/23
2283|Lekenik|Sisačko-moslavačka||20/30 NN 144/23|20/30 NN 144/23
2291|Lepoglava|Varaždinska||21/31 NN 145/23|21/31 NN 145/23
2305|Levanjska Varoš|Osječko-baranjska|half|20/30 NN 114/23|20/30 NN 114/23
2313|Lipik|Požeško-slavonska||20/30 NN 146/23|20/30 NN 146/23
2321|Lipovljani|Sisačko-moslavačka||20/30 NN 114/23|20/30 NN 114/23
2348|Lišane Ostrovičke|Zadarska||20/30 NN 35/25|20/30 NN 35/25
2356|Ližnjan – Lisignano|Istarska||20/30 NN 157/23|20/30 NN 157/23
2364|Lobor|Krapinsko-zagorska||20/30 NN 148/23|20/30 NN 148/23
2372|Lokve|Primorsko-goranska||20/30 NN 114/23|20/30 NN 114/23
5878|Lokvičići|Splitsko-dalmatinska|half|20/30 NN 157/23|20/30 NN 157/23
6246|Lopar|Primorsko-goranska||20/30 NN 114/23|20/30 NN 114/23
2399|Lovas|Vukovarsko-srijemska||20/30 NN 114/23|20/30 NN 114/23
2402|Lovinac|Ličko-senjska||20/30 NN 35/25|20/30 NN 35/25
2429|Lovran|Primorsko-goranska||20/30 NN 114/23|20/30 NN 114/23
2437|Lovreć|Splitsko-dalmatinska||20/30 NN 114/23|20/30 NN 114/23
2445|Ludbreg|Varaždinska||20/31 NN 138/24|20/31 NN 138/24
5487|Luka|Zagrebačka||20/30 NN 157/23|20/30 NN 157/23
2453|Lukač|Virovitičko-podravska|half|20/30 NN 145/23|20/30 NN 145/23
6009|Lumbarda|Dubrovačko-neretvanska||20/30 NN 157/23|20/30 NN 157/23
2461|Lupoglav|Istarska||20/30 NN 35/25|20/30 NN 35/25
2470|Ljubešćica|Varaždinska||20/30 NN 114/23|20/30 NN 114/23
2488|Mače|Krapinsko-zagorska||20/30 NN 114/23|20/30 NN 114/23
5789|Magadenovac|Osječko-baranjska||20/30 NN 146/23|20/30 NN 146/23
5550|Majur|Sisačko-moslavačka|half|20/30 NN 114/23|20/30 NN 114/23
2496|Makarska|Splitsko-dalmatinska||18/31 NN 33/25|18/31 NN 33/25
2500|Mala Subotica|Međimurska||20/30 NN 114/23|20/30 NN 114/23
2518|Mali Bukovec|Varaždinska||20/30 NN 145/23, 153/23|20/30 NN 145/23, 153/23
2526|Mali Lošinj|Primorsko-goranska||20/30 NN 114/23|20/30 NN 114/23
2534|Malinska-Dubašnica|Primorsko-goranska||20/30 NN 114/23|20/30 NN 114/23
2542|Marčana|Istarska||20/30 NN 114/23|20/30 NN 114/23
2569|Marija Bistrica|Krapinsko-zagorska||20/30 NN 114/23|20/30 NN 114/23
5398|Marija Gorica|Zagrebačka||20/30 NN 148/23|20/30 NN 148/23
2577|Marijanci|Osječko-baranjska||20/30 NN 157/23|20/30 NN 157/23
2585|Marina|Splitsko-dalmatinska||20/30 NN 114/23|20/30 NN 114/23
6106|Markušica|Vukovarsko-srijemska|half|20/30 NN 148/23|20/30 NN 148/23
850|Martijanec|Varaždinska||20/30 NN 154/24|20/30 NN 154/24
2593|Martinska Ves|Sisačko-moslavačka||20/30 NN 114/23|20/30 NN 114/23
2607|Maruševec|Varaždinska||20/30 NN 33/25|20/30 NN 33/25
2615|Matulji|Primorsko-goranska||20/30 NN 33/25|20/30 NN 33/25
2631|Medulin|Istarska||20/30 NN 157/23|20/30 NN 157/23
2640|Metković|Dubrovačko-neretvanska||20/30 NN 114/23|20/30 NN 114/23
2658|Mihovljan|Krapinsko-zagorska||20/30 NN 153/23|20/30 NN 153/23
2666|Mikleuš|Virovitičko-podravska|half|20/30 NN 114/23|20/30 NN 114/23
2674|Milna|Splitsko-dalmatinska||20/30 NN 35/25|20/30 NN 35/25
2682|Mljet|Dubrovačko-neretvanska||20/27 NN 30/25|20/27 NN 30/25
2704|Molve|Koprivničko-križevačka||15/25 NN 141/23|15/25 NN 141/23
2739|Mošćenička Draga|Primorsko-goranska||20/30 NN 114/23|20/30 NN 114/23
2747|Motovun – Montona|Istarska||20/30 NN 114/23|20/30 NN 114/23
2755|Mrkopalj|Primorsko-goranska||20/30 NN 154/23|20/30 NN 154/23
876|Muć|Splitsko-dalmatinska||20/30 NN 114/23|20/30 NN 114/23
2763|Mursko Središće|Međimurska||20/30 NN 114/23|20/30 NN 114/23
6173|Murter – Kornati|Šibensko-kninska||20/30 NN 114/23|20/30 NN 114/23
2780|Našice|Osječko-baranjska||20/30 NN 114/23|20/30 NN 114/23
2798|Nedelišće|Međimurska||20/30 NN 114/23|20/30 NN 114/23
6122|Negoslavci|Vukovarsko-srijemska|half|20/30 NN 148/23|20/30 NN 148/23
2801|Nerežišća|Splitsko-dalmatinska||20/30 NN 114/23|20/30 NN 114/23
2810|Netretić|Karlovačka||20/30 NN 114/23|20/30 NN 114/23
2950|Nijemci|Vukovarsko-srijemska||20/30 NN 114/23|20/30 NN 114/23
2828|Nin|Zadarska||20/30 NN 158/23|20/30 NN 158/23
2836|Nova Bukovica|Virovitičko-podravska|half|20/30 NN 114/23|20/30 NN 114/23
2844|Nova Gradiška|Brodsko-posavska||21/31 NN 35/25|21/31 NN 35/25
2852|Nova Kapela|Brodsko-posavska||20/30 NN 157/23|20/30 NN 157/23
2879|Nova Rača|Bjelovarsko-bilogorska||17/27 NN 34/25|17/27 NN 34/25
2887|Novalja|Ličko-senjska||15/25 NN 34/25|15/25 NN 34/25
5541|Novi Golubovec|Krapinsko-zagorska||20/30 NN 114/23|20/30 NN 114/23
2895|Novi Marof|Varaždinska||20/30 NN 146/23, 156/23|20/30 NN 146/23, 156/23
2909|Novi Vinodolski|Primorsko-goranska||20/30 NN 147/23|20/30 NN 147/23
5371|Novigrad|Zadarska||20/30 NN 157/23|20/30 NN 157/23
2917|Novigrad – Cittanova|Istarska||20/31 NN 34/25|20/31 NN 34/25
2925|Novigrad Podravski|Koprivničko-križevačka||20/30 NN 114/23|20/30 NN 114/23
5614|Novo Virje|Koprivničko-križevačka||20/30 NN 114/23|20/30 NN 114/23
2933|Novska|Sisačko-moslavačka||20/30 NN 147/23|20/30 NN 147/23
2941|Nuštar|Vukovarsko-srijemska||20/30 NN 114/23|20/30 NN 114/23
2968|Obrovac|Zadarska||20/30 NN 114/23|20/30 NN 114/23
2976|Ogulin|Karlovačka||20/30 NN 35/25|20/30 NN 35/25
5886|Okrug|Splitsko-dalmatinska||20/30 NN 146/23|20/30 NN 146/23
2992|Okučani|Brodsko-posavska|half|20/30 NN 139/25|20/30 NN 139/25
3000|Omiš|Splitsko-dalmatinska||21/31 NN 33/25|21/31 NN 33/25
3018|Omišalj|Primorsko-goranska||20/30 NN 114/23|20/30 NN 114/23
3026|Opatija|Primorsko-goranska||20/30 NN 114/23|20/30 NN 114/23
3034|Oprisavci|Brodsko-posavska||20/30 NN 114/23|20/30 NN 114/23
3042|Oprtalj – Portole|Istarska||20/30 NN 148/23|20/30 NN 148/23
3069|Opuzen|Dubrovačko-neretvanska||20/30 NN 114/23|20/30 NN 114/23
3077|Orahovica|Virovitičko-podravska||20/30 NN 114/23|20/30 NN 114/23
3085|Orebić|Dubrovačko-neretvanska||20/30 NN 157/23|20/30 NN 157/23
6050|Orehovica|Međimurska||20/30 NN 114/23|20/30 NN 114/23
3093|Oriovac|Brodsko-posavska||20/30 NN 138/24|20/30 NN 138/24
5428|Orle|Zagrebačka||20/30 NN 157/23|20/30 NN 157/23
3115|Oroslavje|Krapinsko-zagorska||20/30 NN 152/23, 114/23|20/30 NN 143/26
3123|Osijek|Osječko-baranjska||20/30 NN 114/23|20/30 NN 114/23
3131|Otočac|Ličko-senjska||20/30 NN 152/23|20/30 NN 152/23
3140|Otok|Splitsko-dalmatinska||17/27 NN 148/25|17/27 NN 148/25
5355|Otok|Vukovarsko-srijemska||20/30 NN 114/23|20/30 NN 114/23
3158|Ozalj|Karlovačka||20/30 NN 147/23|20/30 NN 147/23
3166|Pag|Zadarska||20/30 NN 147/23|20/30 NN 147/23
3174|Pakoštane|Zadarska||20/30 NN 114/23|20/30 NN 114/23
3182|Pakrac|Požeško-slavonska||20/30 NN 147/23|20/30 NN 147/23
3204|Pašman|Zadarska||20/30 NN 114/23|20/30 NN 114/23
3212|Pazin|Istarska||22/30 NN 143/23|22/30 NN 143/23
3239|Perušić|Ličko-senjska||20/30 NN 148/23|20/30 NN 148/23
3247|Peteranec|Koprivničko-križevačka||20/30 NN 157/23|20/30 NN 157/23
3255|Petlovac|Osječko-baranjska|half|20/30 NN 114/23|20/30 NN 114/23
3263|Petrijanec|Varaždinska||20/27 NN 33/25|20/30 NN 136/26
3271|Petrijevci|Osječko-baranjska||20/30 NN 114/23|20/30 NN 114/23
3280|Petrinja|Sisačko-moslavačka||20/30 NN 155/23|20/30 NN 155/23
3298|Petrovsko|Krapinsko-zagorska||20/30 NN 114/23|20/30 NN 114/23
3301|Pićan|Istarska||20/30 NN 114/23|18/28 NN 141/26
5819|Pirovac|Šibensko-kninska||20/30 NN 114/23|20/30 NN 114/23
3310|Pisarovina|Zagrebačka||20/30 NN 114/23|20/30 NN 114/23
3328|Pitomača|Virovitičko-podravska||20/30 NN 131/23|20/30 NN 131/23
3336|Plaški|Karlovačka|half|20/30 NN 114/23|20/30 NN 114/23
3344|Pleternica|Požeško-slavonska||20/30 NN 114/23|20/30 NN 114/23
4553|Plitvička Jezera|Ličko-senjska||20/30 NN 35/25|20/30 NN 35/25
3352|Ploče|Dubrovačko-neretvanska||20/30 NN 146/23|20/30 NN 146/23
3379|Podbablje|Splitsko-dalmatinska||20/30 NN 114/23|20/30 NN 114/23
3387|Podcrkavlje|Brodsko-posavska||20/30 NN 153/23|20/30 NN 153/23
3395|Podgora|Splitsko-dalmatinska||18/30 NN 158/23, 35/25|18/30 NN 158/23, 35/25
3409|Podgorač|Osječko-baranjska|half|20/30 NN 114/23|20/30 NN 114/23
2712|Podravska Moslavina|Osječko-baranjska|half|20/30 NN 114/23|20/30 NN 114/23
6165|Podravske Sesvete|Koprivničko-križevačka||20/30 NN 114/23|20/30 NN 114/23
3417|Podstrana|Splitsko-dalmatinska||20/30 NN 114/23|20/30 NN 114/23
3425|Podturen|Međimurska||20/30 NN 114/23|20/30 NN 114/23
3433|Pojezerje|Dubrovačko-neretvanska||20/30 NN 114/23|20/30 NN 114/23
5444|Pokupsko|Zagrebačka||20/30 NN 146/24|20/30 NN 146/24
3441|Polača|Zadarska||20/30 NN 114/23|20/30 NN 114/23
3450|Poličnik|Zadarska||20/30 NN 153/23|20/30 NN 153/23
3468|Popovac|Osječko-baranjska|half|20/30 NN 114/23|20/30 NN 114/23
3476|Popovača|Sisačko-moslavačka||20/30 NN 114/23|20/30 NN 114/23
3484|Poreč – Parenzo|Istarska||20/30 NN 114/23|20/30 NN 114/23
3492|Posedarje|Zadarska||18/30 NN 152/24|18/30 NN 152/24
3506|Postira|Splitsko-dalmatinska||20/30 NN 114/23|20/30 NN 114/23
5738|Povljana|Zadarska||20/30 NN 149/25|20/30 NN 149/25
3514|Požega|Požeško-slavonska||20/30 NN 156/23|20/30 NN 156/23
3522|Pregrada|Krapinsko-zagorska||21/31 NN 24/25|21/31 NN 24/25
3549|Preko|Zadarska||20/30 NN 114/23|20/30 NN 114/23
3557|Prelog|Međimurska||20/30 NN 114/23|20/30 NN 114/23
3565|Preseka|Zagrebačka||20/30 NN 114/23|20/30 NN 114/23
5894|Prgomet|Splitsko-dalmatinska|half|20/30 NN 114/23|20/30 NN 114/23
6203|Pribislavec|Međimurska||20/30 NN 114/23|20/30 NN 114/23
5908|Primorski Dolac|Splitsko-dalmatinska||20/30 NN 114/23|20/30 NN 114/23
3573|Primošten|Šibensko-kninska||20/30 NN 35/25|20/30 NN 35/25
5835|Privlaka|Vukovarsko-srijemska||20/30 NN 114/23|20/30 NN 114/23
5746|Privlaka|Zadarska||17/30 NN 108/24|17/30 NN 108/24
884|Proložac|Splitsko-dalmatinska||20/30 NN 114/23|20/30 NN 114/23
2984|Promina|Šibensko-kninska||20/30 NN 114/23|20/30 NN 114/23
3581|Pučišća|Splitsko-dalmatinska||20/30 NN 114/23|20/30 NN 114/23
3590|Pula – Pola|Istarska||22/32 NN 154/23, 148/25|22/32 NN 154/23, 148/25
3603|Punat|Primorsko-goranska||15/30 NN 148/23|15/30 NN 148/23
3611|Punitovci|Osječko-baranjska||20/30 NN 114/23|20/30 NN 114/23
3620|Pušća|Zagrebačka||20/30 NN 114/23|20/30 NN 114/23
3638|Rab|Primorsko-goranska||20/30 NN 114/23|20/30 NN 114/23
3646|Radoboj|Krapinsko-zagorska||20/30 NN 157/23, 35/25|20/30 NN 157/23, 35/25
5363|Rakovec|Zagrebačka||20/30 NN 114/23|20/30 NN 114/23
3654|Rakovica|Karlovačka||20/30 NN 114/23|20/30 NN 114/23
3662|Rasinja|Koprivničko-križevačka||20/30 NN 114/23|20/30 NN 114/23
3689|Raša|Istarska||20/30 NN 153/23|20/30 NN 153/23
3697|Ravna Gora|Primorsko-goranska||20/30 NN 114/23|20/30 NN 114/23
3719|Ražanac|Zadarska||20/30 NN 114/23|20/30 NN 114/23
3727|Rešetari|Brodsko-posavska||20/30 NN 143/25|20/30 NN 143/25
5568|Ribnik|Karlovačka||20/30 NN 33/25|20/30 NN 33/25
3735|Rijeka|Primorsko-goranska||20/25 NN 149/25|20/25 NN 149/25
5827|Rogoznica|Šibensko-kninska||20/30 NN 114/23|20/30 NN 114/23
3743|Rovinj – Rovigno|Istarska||20/30 NN 144/23|20/30 NN 144/23
3751|Rovišće|Bjelovarsko-bilogorska||20/30 NN 153/23|20/30 NN 153/23
3760|Rugvica|Zagrebačka||20/30 NN 114/23|20/30 NN 114/23
5916|Runovići|Splitsko-dalmatinska||20/30 NN 114/23|20/30 NN 114/23
3778|Ružić|Šibensko-kninska||20/30 NN 153/23|20/30 NN 153/23
3786|Saborsko|Karlovačka||20/30 NN 114/23|20/30 NN 114/23
3794|Sali|Zadarska||20/30 NN 114/23|20/30 NN 114/23
3808|Samobor|Zagrebačka||18/27 NN 147/23|18/27 NN 147/23
3816|Satnica Đakovačka|Osječko-baranjska||20/30 NN 114/23|20/30 NN 114/23
3824|Seget|Splitsko-dalmatinska||20/30 NN 114/23|20/30 NN 114/23
3832|Selca|Splitsko-dalmatinska||20/30 NN 114/23|20/30 NN 114/23
3859|Selnica|Međimurska||20/30 NN 114/23|20/30 NN 114/23
3867|Semeljci|Osječko-baranjska||20/30 NN 151/23|20/30 NN 151/23
3875|Senj|Ličko-senjska||20/30 NN 114/23|20/30 NN 114/23
5622|Severin|Bjelovarsko-bilogorska||18/28 NN 138/23|18/28 NN 138/23
3883|Sibinj|Brodsko-posavska||20/30 NN 35/25|20/30 NN 35/25
5703|Sikirevci|Brodsko-posavska||20/30 NN 114/23|20/30 NN 114/23
3891|Sinj|Splitsko-dalmatinska||18/30 NN 152/23|15/30 NN 118/26
3905|Sirač|Bjelovarsko-bilogorska||20/30 NN 148/23|20/30 NN 148/23
3913|Sisak|Sisačko-moslavačka||21.6/31.6 NN 152/23, 151/24|21.6/31.6 NN 152/23, 151/24
3930|Skrad|Primorsko-goranska||20/30 NN 114/23|20/30 NN 114/23
3948|Skradin|Šibensko-kninska||20/30 NN 114/23|20/30 NN 114/23
3956|Slatina|Virovitičko-podravska||20/30 NN 114/23|20/30 NN 114/23
3964|Slavonski Brod|Brodsko-posavska||20/30 NN 114/23|20/30 NN 114/23
3972|Slavonski Šamac|Brodsko-posavska|half|20/30 NN 114/23|20/30 NN 114/23
3999|Slivno|Dubrovačko-neretvanska||20/30 NN 114/23|20/30 NN 114/23
4006|Slunj|Karlovačka||20/30 NN 152/23|20/30 NN 152/23
4022|Smokvica|Dubrovačko-neretvanska||20/30 NN 114/23|20/30 NN 114/23
4057|Sokolovac|Koprivničko-križevačka||20/30 NN 114/23|20/30 NN 114/23
4065|Solin|Splitsko-dalmatinska||20/30 NN 114/23|20/30 NN 114/23
4073|Sopje|Virovitičko-podravska|half|20/30 NN 148/23|20/30 NN 148/23
4090|Split|Splitsko-dalmatinska||21.5/32 NN 150/23, 35/25|21.5/32 NN 150/23, 35/25
4103|Sračinec|Varaždinska||20/30 NN 28/25|20/30 NN 28/25
4111|Stankovci|Zadarska||20/30 NN 140/23|20/30 NN 140/23
4120|Stara Gradiška|Brodsko-posavska|half|20/30 NN 153/23, 157/23|20/30 NN 153/23, 157/23
4138|Stari Grad|Splitsko-dalmatinska||20/31 NN 35/25|20/31 NN 35/25
4146|Stari Jankovci|Vukovarsko-srijemska||15/25 NN 153/23|15/25 NN 153/23
4154|Stari Mikanovci|Vukovarsko-srijemska||20/30 NN 154/23|20/30 NN 154/23
4162|Starigrad|Zadarska||20/30 NN 148/23|20/30 NN 148/23
4189|Staro Petrovo Selo|Brodsko-posavska||20/30 NN 114/23|20/30 NN 114/23
4197|Ston|Dubrovačko-neretvanska||20/30 NN 152/24|20/30 NN 152/24
6068|Strahoninec|Međimurska||20/30 NN 114/23|20/30 NN 114/23
4219|Strizivojna|Osječko-baranjska||20/30 NN 114/23|20/30 NN 114/23
4227|Stubičke Toplice|Krapinsko-zagorska||20/30 NN 114/23|20/30 NN 114/23
5517|Stupnik|Zagrebačka||20/30 NN 114/23|20/30 NN 114/23
4235|Sućuraj|Splitsko-dalmatinska|half|20/30 NN 114/23|20/30 NN 114/23
4243|Suhopolje|Virovitičko-podravska|half|20/30 NN 157/23|20/30 NN 157/23
4251|Sukošan|Zadarska||20/30 NN 114/23|20/30 NN 114/23
4260|Sunja|Sisačko-moslavačka|half|20/30 NN 114/23|20/30 NN 114/23
4278|Supetar|Splitsko-dalmatinska||20.5/31 NN 35/25|20.5/31 NN 35/25
5924|Sutivan|Splitsko-dalmatinska||20/30 NN 35/25|20/30 NN 35/25
6076|Sveta Marija|Međimurska||20/30 NN 114/23|20/30 NN 114/23
4324|Sveta Nedelja|Istarska||20/30 NN 114/23|20/30 NN 114/23
4367|Sveta Nedelja|Zagrebačka||18/28 NN 150/23|18/28 NN 150/23
4375|Sveti Đurđ|Varaždinska||20/30 NN 114/23|20/30 NN 114/23
4286|Sveti Filip i Jakov|Zadarska||20/30 NN 114/23|20/30 NN 114/23
4383|Sveti Ilija|Varaždinska||20/30 NN 145/23, 157/23|20/30 NN 145/23, 157/23
4294|Sveti Ivan Zelina|Zagrebačka||20/30 NN 154/23|20/30 NN 154/23
4391|Sveti Ivan Žabno|Koprivničko-križevačka||20/30 NN 114/23|20/30 NN 114/23
4405|Sveti Juraj na Bregu|Međimurska||20/30 NN 114/23|20/30 NN 114/23
4308|Sveti Križ Začretje|Krapinsko-zagorska||20/30 NN 157/23|20/30 NN 157/23
4316|Sveti Lovreč|Istarska||20/30 NN 35/25|20/30 NN 35/25
4413|Sveti Martin na Muri|Međimurska||20/30 NN 114/23|20/30 NN 114/23
4421|Sveti Petar Orehovec|Koprivničko-križevačka||20/30 NN 114/23|20/30 NN 114/23
4332|Sveti Petar u Šumi|Istarska||20/30 NN 157/23|20/30 NN 157/23
4359|Svetvinčenat|Istarska||20/30 NN 35/25|20/30 NN 35/25
5649|Šandrovac|Bjelovarsko-bilogorska||20/30 NN 33/25|20/30 NN 33/25
6084|Šenkovec|Međimurska||20/30 NN 114/23|20/30 NN 114/23
4430|Šestanovac|Splitsko-dalmatinska||20/30 NN 114/23|20/30 NN 114/23
4448|Šibenik|Šibensko-kninska||20/30 NN 114/23|20/30 NN 114/23
4456|Škabrnja|Zadarska||20/30 NN 114/23|20/30 NN 114/23
6149|Šodolovci|Osječko-baranjska|half|20/30 NN 157/23|20/30 NN 157/23
4472|Šolta|Splitsko-dalmatinska||20/30 NN 114/23|20/30 NN 114/23
4499|Špišić Bukovica|Virovitičko-podravska||20/30 NN 114/23|20/30 NN 114/23
4502|Štefanje|Bjelovarsko-bilogorska||20/30 NN 114/23|20/30 NN 114/23
6289|Štitar|Vukovarsko-srijemska|half|20/30 NN 152/24|20/30 NN 152/24
4529|Štrigova|Međimurska||20/30 NN 114/23|20/30 NN 114/23
6319|Tar-Vabriga – Torre-Abrega|Istarska||20/30 NN 143/23|20/30 NN 143/23
4537|Tinjan|Istarska||20/30 NN 114/24|20/30 NN 114/24
4545|Tisno|Šibensko-kninska||20/30 NN 146/23|20/30 NN 146/23
5754|Tkon|Zadarska||20/30 NN 114/23|20/30 NN 114/23
4561|Tompojevci|Vukovarsko-srijemska|half|20/30 NN 114/23|20/30 NN 114/23
4570|Topusko|Sisačko-moslavačka||20/30 NN 114/23|20/30 NN 114/23
4588|Tordinci|Vukovarsko-srijemska||20/30 NN 157/23|20/30 NN 157/23
5576|Tounj|Karlovačka||20/30 NN 114/23|20/30 NN 114/23
4596|Tovarnik|Vukovarsko-srijemska||20/30 NN 114/23|20/30 NN 114/23
6262|Tribunj|Šibensko-kninska||20/30 NN 148/23|20/30 NN 148/23
4600|Trilj|Splitsko-dalmatinska||15/30 NN 141/24|15/30 NN 141/24
4618|Trnava|Osječko-baranjska|half|20/30 NN 114/23|20/30 NN 114/23
4626|Trnovec Bartolovečki|Varaždinska||20/30 NN 35/25, 146/25|20/30 NN 35/25, 146/25
4634|Trogir|Splitsko-dalmatinska||21/31 NN 33/25|21/31 NN 33/25
6017|Trpanj|Dubrovačko-neretvanska||20/30 NN 140/23|20/30 NN 140/23
4642|Trpinja|Vukovarsko-srijemska|half|20/30 NN 114/23|20/30 NN 114/23
5932|Tučepi|Splitsko-dalmatinska||17/30 NN 148/25|17/30 NN 148/25
4669|Tuhelj|Krapinsko-zagorska||20/30 NN 114/23|20/30 NN 114/23
4677|Udbina|Ličko-senjska||20/30 NN 154/23|20/30 NN 154/23
4685|Umag – Umago|Istarska||20/30 NN 114/23|20/30 NN 114/23
4693|Unešić|Šibensko-kninska|half|20/30 NN 114/23|20/30 NN 114/23
4715|Valpovo|Osječko-baranjska||21/31 NN 33/25|21/31 NN 33/25
4723|Varaždin|Varaždinska||21/32 NN 147/23, 151/24|21/32 NN 147/23, 151/24
4731|Varaždinske Toplice|Varaždinska||21/30 NN 138/24|21/30 NN 138/24
4740|Vela Luka|Dubrovačko-neretvanska||20/30 NN 114/23|20/30 NN 114/23
4758|Velika|Požeško-slavonska||20/30 NN 148/23|20/30 NN 148/23
5410|Velika Gorica|Zagrebačka||20/30 NN 114/23|20/30 NN 114/23
4766|Velika Kopanica|Brodsko-posavska||20/30 NN 146/23|20/30 NN 146/23
4774|Velika Ludina|Sisačko-moslavačka||20/30 NN 114/23|20/30 NN 114/23
4782|Velika Pisanica|Bjelovarsko-bilogorska|half|20/30 NN 114/23|20/30 NN 114/23
5657|Velika Trnovitica|Bjelovarsko-bilogorska||20/30 NN 114/23|20/30 NN 114/23
5584|Veliki Bukovec|Varaždinska||20/30 NN 151/24|20/30 NN 151/24
4804|Veliki Grđevac|Bjelovarsko-bilogorska||20/30 NN 151/23|20/30 NN 151/23
4812|Veliko Trgovišće|Krapinsko-zagorska||20/30 NN 141/23, 33/25|20/30 NN 141/23, 33/25
4839|Veliko Trojstvo|Bjelovarsko-bilogorska||20/30 NN 146/25|20/30 NN 146/25
4847|Vidovec|Varaždinska||20/30 NN 140/23|20/30 NN 140/23
4855|Viljevo|Osječko-baranjska|half|20/30 NN 114/23|20/30 NN 114/23
4863|Vinica|Varaždinska||20/30 NN 141/23|20/30 NN 141/23
4871|Vinkovci|Vukovarsko-srijemska||20/30 NN 114/23|21/30 NN 141/26
4880|Vinodolska Općina|Primorsko-goranska||20/30 NN 114/23|20/30 NN 114/23
4898|Vir|Zadarska||20/30 NN 114/23|20/30 NN 114/23
4901|Virje|Koprivničko-križevačka||20/30 NN 114/23|20/30 NN 114/23
4910|Virovitica|Virovitičko-podravska||20/30 NN 152/23|20/30 NN 152/23
4928|Vis|Splitsko-dalmatinska||20/30 NN 114/23|20/30 NN 114/23
4936|Visoko|Varaždinska||20/30 NN 148/23|20/30 NN 148/23
4944|Viškovci|Osječko-baranjska||20/30 NN 114/23|20/30 NN 114/23
4952|Viškovo|Primorsko-goranska||20/30 NN 153/23|20/30 NN 153/23
4979|Višnjan – Visignano|Istarska||20/30 NN 114/23|20/30 NN 114/23
4987|Vižinada – Visinada|Istarska||20/30 NN 151/23|20/30 NN 151/23
5797|Vladislavci|Osječko-baranjska||20/25 NN 148/23|20/25 NN 148/23
4995|Voćin|Virovitičko-podravska|half|20/30 NN 114/23|20/30 NN 114/23
5002|Vodice|Šibensko-kninska||20/30 NN 131/23|20/30 NN 131/23
5029|Vodnjan – Dignano|Istarska||20/30 NN 34/25|20/30 NN 34/25
5843|Vođinci|Vukovarsko-srijemska||20/30 NN 153/23|20/30 NN 153/23
5037|Vojnić|Karlovačka|half|20/30 NN 157/23, 4/25|20/30 NN 157/23, 4/25
5045|Vratišinec|Međimurska||20/30 NN 114/23|20/30 NN 114/23
5053|Vrbanja|Vukovarsko-srijemska||20/30 NN 158/23|20/30 NN 158/23
5061|Vrbje|Brodsko-posavska|half|20/30 NN 33/25|20/30 NN 33/25
5070|Vrbnik|Primorsko-goranska||20/30 NN 114/23|20/30 NN 114/23
5088|Vrbovec|Zagrebačka||20/30 NN 114/23|20/30 NN 114/23
5096|Vrbovsko|Primorsko-goranska||21/31 NN 34/25|21/31 NN 34/25
5118|Vrgorac|Splitsko-dalmatinska||21/25 NN 34/25|21/25 NN 34/25
5126|Vrhovine|Ličko-senjska|half|18/30 NN 146/23|18/30 NN 146/23
5134|Vrlika|Splitsko-dalmatinska||18/28 NN 144/25|18/28 NN 144/25
5142|Vrpolje|Brodsko-posavska||20/30 NN 114/23|20/30 NN 114/23
5169|Vrsar – Orsera|Istarska||20/30 NN 111/25, 149/25|20/30 NN 111/25, 149/25
6254|Vrsi|Zadarska||15/30 NN 148/23|15/30 NN 148/23
5177|Vuka|Osječko-baranjska||20/30 NN 154/23|20/30 NN 154/23
5185|Vukovar|Vukovarsko-srijemska|half|20/30 NN 114/23|20/30 NN 114/23
5193|Zabok|Krapinsko-zagorska||20/30 NN 114/23|20/30 NN 114/23
5207|Zadar|Zadarska||20/30 NN 114/23|20/30 NN 114/23
5959|Zadvarje|Splitsko-dalmatinska||20/30 NN 114/23|20/30 NN 114/23
5215|Zagorska Sela|Krapinsko-zagorska||20/30 NN 114/23|20/30 NN 114/23
1333|Zagreb|Grad Zagreb||23/33 NN 28/25|23/33 NN 28/25
5223|Zagvozd|Splitsko-dalmatinska||20/30 NN 114/23|20/30 NN 114/23
5436|Zaprešić|Zagrebačka||20/30 NN 114/23|20/30 NN 114/23
5231|Zažablje|Dubrovačko-neretvanska|half|20/30 NN 114/23|20/30 NN 114/23
5240|Zdenci|Virovitičko-podravska||20/30 NN 154/23|20/30 NN 154/23
5258|Zemunik Donji|Zadarska||20/30 NN 114/23|20/30 NN 114/23
5266|Zlatar|Krapinsko-zagorska||20/30 NN 114/23|20/30 NN 114/23
5274|Zlatar Bistrica|Krapinsko-zagorska||20/30 NN 114/23|20/30 NN 114/23
5282|Zmijavci|Splitsko-dalmatinska||20/25 NN 136/24|20/25 NN 136/24
5665|Zrinski Topolovac|Bjelovarsko-bilogorska|half|20/30 NN 114/23|20/30 NN 114/23
5304|Žakanje|Karlovačka||20/30 NN 33/25|20/30 NN 33/25
5312|Žminj|Istarska||20/30 NN 35/25|20/30 NN 35/25
5401|Žumberak|Zagrebačka|half|20/30 NN 151/23|20/30 NN 151/23
6025|Župa Dubrovačka|Dubrovačko-neretvanska||20/30 NN 114/23|20/30 NN 114/23
5347|Županja|Vukovarsko-srijemska||21/31 NN 153/24|21/31 NN 153/24
`;
