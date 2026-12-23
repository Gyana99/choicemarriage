import { NgModule } from '@angular/core';
import { RouterModule, Routes, CanActivate } from '@angular/router';
import { ChatComponent } from './chat.component';
import { ChatRoomComponent } from './chat-room/chat-room.component';
import { CheckProfileStatusGuard } from 'src/app/component/check-profile-status.guard';

// /chat is a shell (conversation list + outlet); /chat/:id renders the room inside it.
// Desktop shows both panels; phones show one panel at a time (see ChatComponent).
const routes: Routes = [
  {
    path: '',
    component: ChatComponent,
    children: [
      {
        path: ':chat_rome_id',
        canActivate: [CheckProfileStatusGuard],
        component: ChatRoomComponent,
      },
    ],
  },
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class ChatRoutingModule { }
