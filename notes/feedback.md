This document is a list of feedback I'd like you to implement, divided into two sections: "Do not build" and "Build". Whenever you are told to work through this document, do the following for each bullet point in "Build":
- Read the feedback, and analyze if it makes sense for the project and the scope is clear to you. Ask questions and push back if not. 
- Brainstorm ways to implement the feedback
- Implement and test the feedback
- Modify this file by cutting the implemented bullet point from the "Build" section to "Done" section. Do not change anything else.

## Build
- the "back to a shelf" functionality plays a scrolling animation quickly when returning to a shelf view. When the user hits back, we want them to immediately appear right where they were previously. Remove this animation (when going back, not when scrolling through shelves) such that the camera always starts right where it was when the user navigated away from the page.  In addition, when a user hits back to return to a shelf (and anywhere in the application), ensure they are on the same pagination page they were on before they navigated away.

## Do not Build
- Add updater support to the program
- Change default settings in app
- Newly added sections are only in English
- Move all appearance options under profile so its a profile by profile basis
- Connect to wifi wrapper
- Add sound effects

## Done
- Expand the media card section with the name vertically more such that the title has 2 lines to populate. So many titles are being "..." truncated.
- Change the home view so each "shelf" is 2 rows of the given row size, with the view centered on the middle of the combination of the rows and shelf title card
- The see all changes are nice. refine it by aligning the see all button vertically with the shelf title, and makin it slightly smaller.
- On the search pages, do the following: 1. When the user navigates up with a controller from the top-most search row, pan the camera to the top of the screen, similar to like we do with the home banner to ensure easy view and access to all the search filters. 2. The search page results suffer from the issue of needing to scroll back up through the entire list just to rereach the search/filter/sort options if a user wants to change their query. We need to fix this. I believe pagination at the bottom with the following buttons ("first page", "5 before" "previous page", "current numbered page", "next page", "5 after", "final") would be a good solution with a smaller size per page. However I don't think this will solve the issue. Again, research how netflix and other paginated search frontends are navigated with a controller to ensure the user can easily return to modify their search/filter/sort parameters while browsing the results in a grid.
- The controller search while not on the full search page is not user friendly: The onscreen keyboard fills the whole screen so it is impossible to see the drop-down search results, but they are still semi-visible in the background. Research how Netflix does their controller search UI, which populates results from a list that are visible while an onscreen controller exists. Then, build this.
- Remove carousel as a view, only grid for a unified look.
- Change the "Compact card grid" setting to instead be a slider setting allowing the user to pick how many cards in a row between 5-9. Each option would simply reduce the per-card size to allow up to 9 in a row. 
- The "See All" buttons are difficult to click by controller navigation. Layout wise, their location via dpad/joystick navigation does not make sense, and the button's CSS styling and location does not stand out. Do the following: 1. Adjust the styling of the SEE ALL button to be more visible, potentially using the accent color. Research this from other frontends if needed. 2. Change its position (if necessary) to ensure easy controller access without disrupting navigation between media cards. 3. Add a gamepad/keyboard shortcut that opens See all for the current shelf youre in, set it to "X" for controllers.
- Add search/filter/sort functionality to the pages opened by "SEE ALL". It should match the search capabilities of the search page. Reuse those components for consistency.
- Move notification toasts to appear in the bottom right of the screen instead of the bottom left
- When the application is windowed, a controller navigation is unable to get to the user dropdown menu in the top right, and instead jumps over it to target the window controls on windows (minimize, maximize, close). Ensure the controller can navigate to the user dropdown menu and CANNOT navigate to the window controls on windows, staying contained within the application.
- Add a power button with all the power side menu functionality (except log out) to the profile select menu in the bottom right corner. It should be selectable with a controller and open up the same menu without log out as the power side menu.
- Add a per-profile setting to always start a show with subtitles on (if available) in the current language.
- Change the logo styling in all locations such that the color of the logo is tied to text. Instead, accent color is colored to a background square with rounded edges behind the logo. This background is visible wherever the logo is and is the size of the background of the logo when selected (counting the inner selected accent color)
- On the home screen, we do not want the logo in the upper left to be selectable since it is not something you can interact with
- change the button hint (the list of what buttons do in the bottom right) to be a footer that is fixed to the bottom of the app spanning the whole width (minus the side menu). It should contain the button hints with small padding and be a slim footer on the bottom
- The selected outline currently is a white selected around an accent color for almost everything and it's a bit much. Remove the white selected outline so selected only has an accent outline. For places like selecting buttons that are the selected color, instead use the text color.
- The help and shortcuts link which opens "Keyboard Shortcuts" Should show controller shortcuts when a controller is being used. It should also be called "Controller Shortcuts" when a controller is being used.
- There is no unified way to scroll with a controller on keyboard shortcuts or to scroll down/up on a given page. we could do this with the right joystick.
- Clicking the "Done" shortcut when searching should automatically search instead of closing the keyboard
- There should be a game pad shortcut for shift and caps lock on the gamepad keyboard. Research how steam does this on big picture mode.
- Selecting one of the side menu settings (Home, Library, Downloads, Settings) with a controller should minimize the side menu. Pressing the B button when the side menu is open should minimize it instead of going back
- The Start button should open the side menu instead of clicking on the profile
- Under settings -> Profile, this page looks way to claustrophobic and tight. Move kid profile and profile pin vertically before all the other settings and determine if there is a better layout for this section
- Hitting "Close" when search is open should fully back out of the search bar being focused, whereas right now it just backs out to a screen with the search bar focused without a virtual keyboard.
- When you have a title within a row/shelf selected, you should be able to hit the left/right arrow buttons on the row with LB/RB. using the joystick to scroll to the end of a row left or right should then allow you to select the left/right arrow button if you continue to move in that direction. Currently there is no clear way to scroll on rows with a controller and it is not navigable.
- On the profile pictures in the upper right, the selected outline is a circle but the profile picture itself is a rounded square. It is clear when it is selected that the profile picture does not fill the entire selected area and looks off. Change the profile picture select to be a rounded square and make sure the profile picture fills/stretches to fit it
- Have a header that contains the "lunchbox TV" title, search, time, and profile pic. The background color should be Surface 1, 2, or 3, whatever makes the most sense to you. Keep the padding small like the footer. Do not start showing the background image/gradient until below the header.
- Make all carousel cards the same size, and reduce the size of the cards such that 5 can comfortably display per row as default.
- moving right on the right most carousel icon in a row move selected control to "see all" instead of the right arrow. From the right most carousel title, we only want to move to see all with moving up and want moving right to move to the right arrow.
- Increase the margins/padding between the arrows and carousel grid, they are right next to each other. 
- Like playlists, change the selected layout on media grids like on the carousel to only surround the capsule art and not the text.
- in the settings menu, have the "Settings title, settings for, search settings" be sticky and stay at the top when scrolling down through the settings page.
- change the grid view to only show 2 full rows, no more.
- moving down on the second from the middle carousel grid media icons should move the selected cursor down, not to the middle of the carousel. moving up should not select the search bar when it does, but instead move up with the exception of when no other controls are further up. Audit the controller navigation for carousel and grids on the home screen, it doesnt seem accurate.
- When the side menu expands, the footer displays over it. Ensure the side menu renders over the footer.
- hide the footer when watching media so media watching is fullscreen
- Clicking/Selecting any of the buttons on sort/show/the filters on the search results page looks weird, both with mouse and gamepad. It flashes and is jumpy going back and forth between colored accent and faded accent. Identify what they both look like to fix them.
- Pressing down on the 2nd or 4th media item in a carousel grid selects the 3rd item still instead of selecting the one in the next row down.
- When an element in a row on the home screen is selected, including the "See All", medias, arrow buttons, center the currently selected shelf in the middle of the visible view. Do this via the existing transition speed/animation when changing the selected control. For the shelf on the bottom and the banner on the top, have the view scroll to the bottom/top respectively.
- On the user profile select screen, the selected profile is selected with a white outline around the profile picture and an accented color outline around the profile picture and name. This messy, remove profile+name selection and recolor the outline around the profile picture to be the accent color.
- Make the play/resume button on the home banner be the darkened accent color when not selected (like SEE ALL)
- When you click a media grid on a shelf, and then hit the back button, your view is returned to the shelf, but it is not centered. Ensure when hitting the back button to return to a shelf, it is centered correctly on the shelf
- When using the controller/arrow keys to scroll to a new shelf with a small number of media (ex. 1), navigation will skip past the shelf if there is no media on the shelf directly below/above it. Change it so if there is no media on the next shelf vertical of the currently selected media, it instead selects the closest media horizontally on the next shelf instead of skipping over the shelf.
- Cast lists are not controller navigable. We should be able to scroll with a controller on these pages. Question: Does TMDB have functionality to create an actor page? If so, I would like the following: The Cast list page is able to be navigable with a controller, with an accented color outline around the currently selected actor. On selecting an actor, it will take you to an actor info page that will display a photo, information on the actor, and the list of media they are in chronologically from most recent descending. The user will be able to click into one of these medias to go to that media's details page.
