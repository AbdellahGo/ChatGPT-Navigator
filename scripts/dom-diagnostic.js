(() => {
  // Run as a DevTools snippet on the affected tab after the conversation loads.
  // Read only marker presence, counts, layout flags, and focus category.
  const markers = {
    navigation_content: '[data-thread-user-message-navigation-content]',
    rail_transcript: '[data-rail-chat-transcript]',
    classic_thread: '#thread,[data-testid="conversation-thread"]',
    timeline_scroll: '.thread-scroll-container,[data-app-action-timeline-scroll]',
    opening_skeleton: '[data-thread-opening-skeleton]',
    virtualized_turns: '[data-virtualized-turn]',
    stable_turn_markers: '[data-turn-key]',
    accepted_prompt_markers: '[data-accepted-prompt-id]',
    user_bubbles: '[data-user-message-bubble]',
    assistant_containers: '[data-chatgpt-assistant-response]',
    composer: '[data-thread-composer-backdrop],#prompt-textarea,#pending-conversation-input',
    native_left_panel: 'aside[data-app-shell-left-panel-appearance],#app-shell-sidebar',
  };
  const roles = 'user,assistant,tool,system'.split(',');
  const count = (selector, root = document) => root.querySelectorAll(selector).length;
  const mains = [...document.querySelectorAll('main,[role="main"]')];
  const queries = (selector) => [...new Set(mains.flatMap((main) => [...main.querySelectorAll(selector)]))];
  const visible = (element) => {
    if (element.closest('[hidden],[aria-hidden="true"],[inert]')) return false;
    for (let box = element; box; box = box.parentElement) {
      const style = getComputedStyle(box);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0' || style.contentVisibility === 'hidden') return false;
      if (style.display !== 'contents') return box.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) !== false;
    }
    return false;
  };
  const tally = (role) => {
    const candidates = queries('[data-message-author-role="' + role + '"],[data-turn="' + role + '"]');
    const reasons = { hidden: 0, outside_thread_controls: 0, nested_same_role: 0, conflicting_role: 0 };
    const ids = { message_marker_present: 0, turn_marker_present: 0, display_contents: 0, explicit_text_marker: 0 };
    let geometricTargets = 0;
    for (const element of candidates) {
      const outer = element.parentElement?.closest('[data-message-author-role]');
      const turn = element.closest('[data-turn]');
      if (!visible(element)) reasons.hidden += 1;
      if (element.closest('aside,nav,[data-thread-scroll-footer],[data-composer-input],[role="toolbar"]')) reasons.outside_thread_controls += 1;
      if (outer?.matches('[data-message-author-role="' + role + '"]')) reasons.nested_same_role += 1;
      if ((outer && !outer.matches('[data-message-author-role="' + role + '"]')) ||
          (turn && !turn.matches('[data-turn="' + role + '"]'))) reasons.conflicting_role += 1;
      if (element.hasAttribute('data-message-id')) ids.message_marker_present += 1;
      if (turn?.hasAttribute('data-turn-id')) ids.turn_marker_present += 1;
      if (getComputedStyle(element).display === 'contents') ids.display_contents += 1;
      if (element.matches('[data-message-content],.whitespace-pre-wrap,.user-message-bubble-color') ||
          element.querySelector('[data-message-content],.whitespace-pre-wrap,.user-message-bubble-color')) ids.explicit_text_marker += 1;
      if (role === 'assistant' && visible(element)) {
        geometricTargets += [...element.querySelectorAll('p,h1,h2,h3,h4,h5,h6,pre,table,figure,img,canvas,iframe,ul,ol')].filter(visible).length;
      }
    }
    return { candidates: candidates.length, rejection_flags: reasons, marker_counts: ids, geometric_target_estimate: geometricTargets };
  };
  const active = document.activeElement;
  const componentCounts = Object.fromEntries(['text','title','table','svg','image','card','code'].map((type) =>
    [type, queries('[data-chatgpt-assistant-response] [data-d-component="' + type + '"]').filter(visible).length]));
  return {
    main_roots: mains.length,
    shell_markers: Object.fromEntries(Object.entries(markers).map(([name, selector]) => [name, count(selector)])),
    role_shapes: Object.fromEntries(roles.map((role) => [role, tally(role)])),
    modern_anchor_shapes: {
      component_counts: componentCounts,
      selection_id_markers: count('[data-chatgpt-assistant-response] [data-chatgpt-selection-message-id]'),
      dil_id_markers: count('[data-chatgpt-assistant-response] [data-dil-message-id]'),
      responses_with_multiple_search_tokens: queries('[data-chatgpt-assistant-response][data-chatgpt-search-message-ids]')
        .filter((element) => (element.getAttribute('data-chatgpt-search-message-ids') ?? '').trim().split(/\s+/u).length > 1).length,
    },
    top_document_has_focus: document.hasFocus(),
    top_document_focus: active?.matches('[data-chatgpt-navigator]') ? 'navigator' :
      active?.closest(markers.composer) ? 'native_composer' : 'other',
  };
})();

