# Makefile for Touchscreen Toggle GNOME Extension

UUID = touchscreen-toggle@athmapriyan
EXTENSIONS_DIR = $(HOME)/.local/share/gnome-shell/extensions/$(UUID)
ZIP_NAME = $(UUID).shell-extension.zip

.PHONY: all clean compile pack install uninstall

all: compile

compile:
	glib-compile-schemas schemas/

pack: compile
	gnome-extensions pack \
		--extra-source=prefs.js \
		--extra-source=stylesheet.css \
		--extra-source=icons \
		--schema=schemas/org.gnome.shell.extensions.touchscreen-toggle.gschema.xml \
		--force \
		--out-dir=. \
		.

install: compile
	./install.sh

uninstall:
	./uninstall.sh

clean:
	rm -f $(ZIP_NAME)
	rm -f schemas/gschemas.compiled

