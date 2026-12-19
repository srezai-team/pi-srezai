import { DynamicBorder } from "@earendil-works/pi-coding-agent";
import { Container, Input, Spacer, Text } from "@earendil-works/pi-tui";

/**
 * Masks the API key while rendering. pi-tui's Input renders directly from
 * getValue(), so swap the visible value for asterisks and restore it after.
 */
class MaskedInput extends Input {
  render(width) {
    const secret = this.getValue();
    this.setValue("*".repeat(secret.length));
    try {
      return super.render(width);
    } finally {
      this.setValue(secret);
    }
  }
}

class FocusableContainer {
  constructor(container, input, tui) {
    this.container = container;
    this.input = input;
    this.tui = tui;
    this._focused = false;
  }

  get focused() {
    return this._focused;
  }

  set focused(value) {
    this._focused = value;
    this.input.focused = value;
  }

  render(width) {
    return this.container.render(width);
  }

  handleInput(data) {
    this.input.handleInput(data);
    this.tui.requestRender();
  }

  invalidate() {
    this.container.invalidate();
  }
}

export async function promptForApiKey(ctx) {
  if (ctx.mode !== "tui") {
    ctx.ui.notify("/srezai-setup requires Pi's interactive TUI.", "error");
    return undefined;
  }

  return ctx.ui.custom((tui, theme, _keybindings, done) => {
    const container = new Container();
    const input = new MaskedInput();
    input.onSubmit = (value) => done(value.trim() || undefined);
    input.onEscape = () => done(undefined);

    container.addChild(new DynamicBorder((text) => theme.fg("accent", text)));
    container.addChild(new Spacer(1));
    container.addChild(new Text(theme.fg("accent", theme.bold("Configure srezAI")), 1, 0));
    container.addChild(
      new Text(
        "Enter your srezAI API key. It is masked, stored in ~/.pi/agent/srezai.json with mode 0600, and never added to chat history.",
        1,
        0,
      ),
    );
    container.addChild(new Spacer(1));
    container.addChild(input);
    container.addChild(new Spacer(1));
    container.addChild(new Text(theme.fg("dim", "Enter to validate and save • Esc to cancel"), 1, 0));
    container.addChild(new Spacer(1));
    container.addChild(new DynamicBorder((text) => theme.fg("accent", text)));

    return new FocusableContainer(container, input, tui);
  });
}
