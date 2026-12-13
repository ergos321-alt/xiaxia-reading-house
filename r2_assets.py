"""Allowlisted private R2 assets. Lazy reads avoid startup database access."""
import hashlib
from functools import lru_cache
import database as db

DIGESTS = {
    "r2/stationery.webp": "105ce4b904eac21c361a5794a4a3c3602f876bffb0ffdeed51b54547af35c72e",
    "r2/ruled.webp": "9efd4f127643b1c5085d6554e3fa75fde0c433d8810a02d62f7f7ac61dfbc3ad",
    "r2/envelope.webp": "940479f2db89e72eba0e1c9a9410884edadba390f378bd4c98843fd4e4f8a2a5",
    "r2/arm.webp": "49d647358f92b1e448c06a075a8cc04dd055f8a4eca2cefcc395e3b15f77185a",
    "r2/autumn.webp": "20e225869c03dd08f14875bd156a39726d976c45dda52db1640c892ca1f5cbbb",
    "r2/bed.webp": "5a00d1a1dcaed2dc199b330532cbce1bf0d560a1d9fd58d12f248c94e470665c",
    "r2/blue.webp": "bbfac86c381d8ced8673fadb347d204c78a82a4e4507204daa3992cf2a38fda8",
    "r2/board.webp": "9e0ae30d475307b1ed2d40c77a0e737a219ca87437ef22a393de49d3b3d6a416",
    "r2/books.webp": "625c53a7959b74e7b3c2d5b59bdda7c500a6236d133b80dd5dac513a64101814",
    "r2/closed.webp": "303bf803e2b6159fbc49fc0fcb3dbee6c38318ebbe5bce4a36a7bf198352c681",
    "r2/contact.webp": "5e27a7959b7addd7e572cd478a5f6cbd1ed09200d8b7dd5420166d47590637b8",
    "r2/curl.webp": "8041441da4395b99a81bd4ee89e111aa4f669b5b113a1207c6a52b211415ae78",
    "r2/deskGlow.webp": "f2ffd9d42925fca4a3b5b564755f775dc0c9bcf3bdc181293fc4d012b20d7e8d",
    "r2/deskLamp.webp": "fd05b46c8f6476767e60bd914152e2aaf4f96a84a7c429bf2234ebb2876d8171",
    "r2/firefly.webp": "d1d412cafa16a8f7a2b3ed423ae41c9271fcb698ac3d18a3282c2e865f1072f1",
    "r2/floorGlow.webp": "bd73d8ab454fd13782b9876cae01a0f9ce566f9e70be4d714bdd489684543040",
    "r2/floorlamp.webp": "152dbda630a6beaa14fd737ac58bcfc145ba608cedff1e9da023cfa5d6add5a0",
    "r2/flowers.webp": "19bb826e76b7e6a391f5d2c73e9ef4dae50564ed148ab9ad62469dc2f7d56cff",
    "r2/frame.webp": "588c3300ca1adc09c7db3e7960c9dc5aa7837c974dd5f60f6f19d41a436550a2",
    "r2/layout.json": "dbeb879f983f1820c52aea46dd525de72588e55a76a6bdcd38cb52ba04a78ba4",
    "r2/mail.webp": "e649775280e49b20637e0c01d0f9c8299b3d992ec533e12591c1276d158a4b37",
    "r2/mist.webp": "9a1990065eeb2d4162b3fc047b0b0516c501e204e33a066e68acbddc0f3a7b31",
    "r2/moon.webp": "9355663e934a9fd480231fde4808755d6d7a715a8d14939111c6c03b29606994",
    "r2/nest.webp": "daef13eb828b7a181b62cb99f3ded784d6f6e4e621c9b62ca85a2d4f3a85b2ae",
    "r2/note.webp": "7e07c0b6fbfe6bf60b4a7629993ec6f3183355302a15591c0220ad13e51714cb",
    "r2/open.webp": "474b4e90a119b00c7c8627643315399917060abe80a35a56b47e4023b124fd9e",
    "r2/paws.webp": "9dad99f01a478d36aeaa7faecc0e352b56aab81960789d1c16b2047a15f90c75",
    "r2/photo.webp": "81a4ed0c5adefe196f7fea676950bb6c851a9a8d31fe18c9370ae755a349c236",
    "r2/pillow.webp": "e708bc063415ff9eb2265b778cdccec2e39023b4af7280ac748d4f8b737d73db",
    "r2/plant.webp": "417ca36bb87e34ce4798becea3408f312ecff7d8b6c2f99a2bc4bb9b1ab0529f",
    "r2/player.webp": "04e3b0a21d188f054e49cc1fd1c2252d1d30b9a2e79eae8d97cba947b7c8eba5",
    "r2/rain.webp": "f9bf7e5ae01fed5819fdd0bf2d50660ec45f8482266449cde35d1324fc59e3fc",
    "r2/records.webp": "0a05a25f56c4e1b4cae67700e30cdbd6711f13d517f193777edb2228c6e2f2f2",
    "r2/red.webp": "f09e319fef3e3ebc41a56ec0dc226cb8e5926f2641fde04347cdcae7edf1d8b6",
    "r2/rest.webp": "1afbb4976ccad25082c94226c269c7bf7f86de599a0aa6fa0667fa1d1a64639c",
    "r2/sit.webp": "7f631a51776caaedab1cf8afdc5706271f4126384563068892520ccea354f913",
    "r2/snow.webp": "78cadea431b229697f0eec77fc0b7f2362f9122e951e0ed0608b82f55013dc04",
    "r2/soft.webp": "fae4c1cf0c583fdc8d4486cd16e032c9a43aaf3a6cb470eaa0d2dca4b2493398",
    "r2/spring.webp": "daf693ed449c112b75698f19a3d3755086426f8a947277e9e6568c51ce1a9593",
    "r2/stand.webp": "52861b233473b914964d959dc2b0637e3dc5338b8d34caafe44a1d802b9c9a18",
    "r2/summer.webp": "2c9de3073bbc6f8ee88b1ce2c2221d02176d98bfbc31dc95d5696da4b1c6932d",
    "r2/table.webp": "e7dd1d6122b3c4a162ea70d18b13091dd33151ceb7f88a8d84fa10016f1dae62",
    "r2/tall-small.webp": "793cefe8183004c9714c825d0995b56579be251b869557b59df313337bbbb77e",
    "r2/tall.webp": "e6b2c6b9c221c20d58b160a43cf237d1ac19ec38572837c125abd2492882bb7a",
    "r2/tea.webp": "586016a35810846e3ddc2eb86a41ac1c0a11c93a85a84877576f8a41bf722a7b",
    "r2/vinyl.webp": "f849c8e147a9ad78a3bd4ccd58880aea39092f7ebc1717dc6e536c9444200356",
    "r2/wide.webp": "703023244855b75e5beab42a7c393e291ba7c1d0adbbd72fa1f4ad030fc48293",
    "shelf/add.svg": "3da5b2953c11df65b12bf9ebbaa72181f58a2949e07a30cad826b0e21a8437a9",
    "shelf/back.svg": "c4288150c7618809497bd218bdf8179f457dd7ae6c0bc2d9fb80ea76f2d551a3",
    "shelf/back.webp": "5a87c140a069e691bfddf0283f96e5fbb4c6e6f35b6e66794f644eb3de918b98",
    "shelf/cat.webp": "43981e6d73adb292120ab4697ba2307a580d8880ad4eb8eab2b6c4eb4e11a550",
    "shelf/close.svg": "275d5ee04517a00be889fc7e1394037b656ef514a09e7fa1d82be86316480501",
    "shelf/expand.svg": "e23a9b2443addbdd1cc35dd92269a0c4f968eb0508bfa95c873b2d891000a0a9",
    "shelf/falloff.webp": "325f72769f8b39d97515c9f7870d55da1c899cbc755e94e5c6fe5bdbcb0d3633",
    "shelf/ledge.webp": "dead8b6289bc7bcf735c1dc9403c66d7178784483dddcf24684b0ab30e229d9e",
    "shelf/pup.webp": "0f06317166cc51bac89336ae90f27d97a82035c71d82bb6cb988dfc7c1540931",
    "editions/calendar.png": "7e3f83d6618868a0b223621476a9d17df644806e9d4682539734fd7141d66e65",
    "editions/ginkgo.png": "3333f1d26668b487d7e03b989ccfd8a8f0abe096bf9f2bb0b75c7a2ef76b1a06",
    "editions/letter.png": "b601054f24b9e0806aab0ce2942364c5626e4287b251cf66eb73bbdc3f943c46",
    "editions/minimal.png": "5f06b77b662f1544339ae1c34a51619dc809d40026eb9414b571c69bb613ecf4",
    "editions/pair.png": "fa8bfb99d5b0e5f674dc12111bc772545e4fa0c0413fdc4b6d0eb1d8801fb93c",
    "editions/photo.png": "bc1bd00e0c85434b26ba6ba3b2f587218b12d6fe58e47a714866142501689229",
    "editions/fog.jpg": "87f3b95515a5618f6ada65fce841bb9e96e4acfe0cd4e1e5c4e721333e553422",
    "editions/lake.jpg": "36265e166aa1ace3a4eac8c0232dac4359991c0f4e53519504ca5631ebea0ecc"
}


@lru_cache(maxsize=80)
def asset(key):
    checksum = DIGESTS[key]
    rows = db.fetch_all("select payload from reading_private.art where name=%s order by part", ("r2/"+checksum,))
    data = b"".join(row["payload"] for row in rows)
    if hashlib.sha256(data).hexdigest() != checksum:
        raise RuntimeError("Private asset integrity check failed")
    return data
