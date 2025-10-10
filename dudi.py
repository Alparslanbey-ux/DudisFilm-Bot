import logging
import asyncio
import tempfile
import shutil
import os
from typing import Dict, Any

import yt_dlp
from telegram import Update, InlineKeyboardButton, InlineKeyboardMarkup
from telegram.constants import ChatAction
from telegram.ext import Application, CommandHandler, ContextTypes

# BURAYA KENDI TOKEN'INI YAZ
BOT_TOKEN = "PASTE_YOUR_TELEGRAM_BOT_TOKEN_HERE"

DESTEK_URL = "https://t.me/Dudisbilgilendirme"
SAHIP_URL = "https://t.me/Neyebakiyonalo"

logging.basicConfig(
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
    level=logging.INFO,
)
logger = logging.getLogger("dudi-bot")


def download_youtube_audio(query: str) -> Dict[str, Any]:
    """
    YouTube'da arama yapar ve en iyi sesi MP3'e çevirir.
    file_path, title, uploader, duration, webpage_url, temp_dir döner.
    """
    temp_dir = tempfile.mkdtemp(prefix="ytmp3_")

    # 1) Arama
    search_opts = {
        "quiet": True,
        "no_warnings": True,
        "default_search": "ytsearch",
        "noplaylist": True,
    }
    with yt_dlp.YoutubeDL(search_opts) as ydl:
        search_result = ydl.extract_info(f"ytsearch1:{query}", download=False)

    if not search_result or not search_result.get("entries"):
        shutil.rmtree(temp_dir, ignore_errors=True)
        raise ValueError("Aradığınız şarkı bulunamadı.")

    video = search_result["entries"][0]
    url = video.get("webpage_url") or video.get("url")
    if not url:
        shutil.rmtree(temp_dir, ignore_errors=True)
        raise ValueError("Geçersiz video sonucu.")

    # 2) MP3 olarak indir
    outtmpl = os.path.join(temp_dir, "%(title)s [%(id)s].%(ext)s")
    dl_opts = {
        "format": "bestaudio/best",
        "outtmpl": outtmpl,
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "postprocessors": [
            {
                "key": "FFmpegExtractAudio",
                "preferredcodec": "mp3",
                "preferredquality": "192",
            },
        ],
    }

    with yt_dlp.YoutubeDL(dl_opts) as ydl:
        info = ydl.extract_info(url, download=True)
        pre_filename = ydl.prepare_filename(info)

    base, _ = os.path.splitext(pre_filename)
    mp3_path = base + ".mp3"

    if not os.path.exists(mp3_path):
        # Yedek: klasördeki ilk mp3'ü bul
        for name in os.listdir(temp_dir):
            if name.lower().endswith(".mp3"):
                mp3_path = os.path.join(temp_dir, name)
                break

    if not os.path.exists(mp3_path):
        shutil.rmtree(temp_dir, ignore_errors=True)
        raise RuntimeError("MP3 dosyası oluşturulamadı. Lütfen tekrar deneyin.")

    return {
        "file_path": mp3_path,
        "title": info.get("title"),
        "uploader": info.get("artist") or info.get("uploader") or info.get("channel"),
        "duration": info.get("duration"),
        "webpage_url": info.get("webpage_url") or url,
        "temp_dir": temp_dir,
    }


async def start(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    text = (
        "Merhaba!\n\n"
        "Bir şarkı indirmek için:\n"
        "/indir <şarkı adı>\n\n"
        "Örnek: /indir Sezen Aksu Gülümse"
    )
    keyboard = [
        [
            InlineKeyboardButton("Destek", url=DESTEK_URL),
            InlineKeyboardButton("Sahip", url=SAHIP_URL),
        ]
    ]
    reply_markup = InlineKeyboardMarkup(keyboard)
    if update.message:
        await update.message.reply_text(text, reply_markup=reply_markup)


async def indir(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not update.message:
        return

    query = " ".join(context.args).strip() if context.args else ""
    if not query:
        await update.message.reply_text("Kullanım: /indir <şarkı adı>")
        return

    status_msg = await update.message.reply_text(f"Aranıyor: {query}")
    result: Dict[str, Any] | None = None

    try:
        result = await asyncio.to_thread(download_youtube_audio, query)
    except Exception as e:
        logger.exception("İndirme hatası: %s", e)
        try:
            await status_msg.edit_text("Bir hata oluştu. Lütfen tekrar deneyin.")
        except Exception:
            pass
        return

    try:
        await status_msg.edit_text("Gönderiliyor...")
    except Exception:
        pass

    try:
        await context.bot.send_chat_action(
            chat_id=update.effective_chat.id, action=ChatAction.UPLOAD_AUDIO
        )
        file_path = result["file_path"]
        title = result.get("title") or query
        performer = result.get("uploader") or "YouTube"
        duration = result.get("duration")
        caption = f"{title}\nKaynak: {result.get('webpage_url', '')}".strip()

        with open(file_path, "rb") as f:
            await update.message.reply_audio(
                audio=f,
                title=title,
                performer=performer,
                duration=duration,
                caption=caption,
            )

        try:
            await status_msg.delete()
        except Exception:
            pass
    except Exception as e:
        logger.exception("Gönderim hatası: %s", e)
        try:
            await status_msg.edit_text("Dosya gönderilemedi. Lütfen tekrar deneyin.")
        except Exception:
            pass
    finally:
        if result and result.get("temp_dir"):
            shutil.rmtree(result["temp_dir"], ignore_errors=True)


def main() -> None:
    if not BOT_TOKEN or len(BOT_TOKEN) < 10:
        print("Lütfen en üstteki BOT_TOKEN alanını gerçek token ile doldurun.")
        return

    app = Application.builder().token(BOT_TOKEN).build()
    app.add_handler(CommandHandler("start", start))
    app.add_handler(CommandHandler("indir", indir))

    logger.info("Bot başlatılıyor...")
    app.run_polling(allowed_updates=None)


if __name__ == "__main__":
    main()
