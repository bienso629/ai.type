export interface Shortcut
{
    id: string;
    _id?: string;
    label: string;
    description?: string;
    icon: string;
    link: string;
    useRouter: boolean;
    order?: number;
    createdAt?: string | null;
    updatedAt?: string | null;
}
